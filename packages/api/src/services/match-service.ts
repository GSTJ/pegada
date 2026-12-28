import type { Language } from "@pegada/shared/i18n/types/types";
import type { Message } from "@prisma/client";

import prisma from "@pegada/database";
import { ANALYTICS_EVENTS } from "@pegada/shared/analytics/events";
import { IMAGE_STATUS } from "@pegada/shared/schemas/dog-schema";
import { Prisma } from "@prisma/client";

import { dogSelect } from "../dtos/dog-dto";
import { sendError } from "../errors/errors";
import { captureEvent, secondsBetween } from "../shared/analytics";
import { transformDistanceBetweenUserAndDog } from "../shared/dog-distance";
import { resolveRecipientLanguage } from "../shared/recipient-language";
import { PushNotificationService } from "./push-notification-service";
import { TranslationService } from "./translation-service";

/** The two people a new match belongs to, as `createMatch` hands them back. */
type MatchParticipants = {
  requester: { id: string; createdAt: Date };
  responder: { id: string; createdAt: Date };
};

/** A match and its newest message that was not deleted, whose `id` is null when there is none. */
type MatchRow = { dogMatchId: string; otherDogId: string } & (
  | Message
  | { id: null }
);

/**
 * Every column of Message, read off the schema so a new one reaches the raw
 * query in `getMatchesForDog` by itself, the way it would with an `include`.
 */
const MESSAGE_COLUMNS = Prisma.raw(
  Object.values(Prisma.MessageScalarFieldEnum)
    .map((column) => `"Message"."${column}"`)
    .join(", "),
);

class MatchService {
  language?: Language;

  constructor(props: { language?: Language }) {
    this.language = props.language;
  }

  async createMatch(
    requesterId: string,
    responderId: string,
    db: Pick<Prisma.TransactionClient, "match">,
  ) {
    const existingMatches = await db.match.findMany({
      where: {
        deletedAt: null,
        OR: [
          { requesterId, responderId },
          { requesterId: responderId, responderId: requesterId },
        ],
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });

    const [existingMatch, ...duplicates] = existingMatches;
    if (existingMatch) {
      if (duplicates.length > 0) {
        await db.match.updateMany({
          where: { id: { in: duplicates.map(({ id }) => id) } },
          data: { deletedAt: new Date() },
        });
        sendError("Duplicate active matches were closed");
      }

      return {
        match: existingMatch,
        notification: null,
        created: false,
        participants: null,
      };
    }

    const match = await db.match.create({
      data: {
        requesterId,
        responderId,
      },
      select: {
        id: true,
        requesterId: true,
        // Both users' ids and signup times ride along on the row that is being
        // written anyway. Analytics used to re-query for them after the commit,
        // which on a serverless runtime is a database round trip racing the
        // freeze that follows the response.
        requester: {
          select: { user: { select: { id: true, createdAt: true } } },
        },
        responder: {
          select: {
            name: true,
            user: {
              select: {
                id: true,
                createdAt: true,
                pushToken: true,
                language: true,
                country: true,
              },
            },
          },
        },
      },
    });

    // The push goes to the responder, so it is written in their language, not
    // the language of the person whose swipe just created the match.
    const lng = resolveRecipientLanguage(match.responder.user, this.language);

    const notification = match.responder.user.pushToken
      ? {
          to: match.responder.user.pushToken,
          title: TranslationService.translate(
            "server:notification.match.title",
            {
              lng,
              replace: { name: match.responder.name },
            },
          ),
          body: TranslationService.translate("server:notification.match.body", {
            lng,
          }),
          data: {
            url: `match/${match.id}/${match.requesterId}`,
          },
          userId: match.responder.user.id,
          pushKind: "match" as const,
        }
      : null;

    // `created` tells a first match apart from the caller re-finding one that
    // already existed. Both return a match; only one of them is an event.
    return {
      match: { id: match.id },
      notification,
      created: true,
      participants: {
        requester: match.requester.user,
        responder: match.responder.user,
      },
    };
  }

  /**
   * Records a new match against both people, one capture each.
   *
   * PostHog attributes an event to a single person, and a match belongs to two.
   * Sent twice, from each side's point of view, so "matched" is a step both
   * users' funnels can contain — a single event would make the responder look
   * like someone who never matched.
   *
   * `seconds_since_signup` is what turns this into a cohort answer: how long a
   * new user waits for their first match is the number that decides whether
   * they come back.
   *
   * Synchronous, and reads nothing back from the database: both people arrive
   * on the row `createMatch` already wrote.
   */
  static captureMatchCreated({
    matchId,
    participants,
  }: {
    matchId: string;
    participants: MatchParticipants;
  }) {
    try {
      const { requester, responder } = participants;
      const now = new Date();

      captureEvent(requester.id, ANALYTICS_EVENTS.MATCH_CREATED, {
        match_id: matchId,
        other_user_id: responder.id,
        seconds_since_signup: secondsBetween(requester.createdAt, now),
      });

      captureEvent(responder.id, ANALYTICS_EVENTS.MATCH_CREATED, {
        match_id: matchId,
        other_user_id: requester.id,
        seconds_since_signup: secondsBetween(responder.createdAt, now),
      });
    } catch (error) {
      sendError(error);
    }
  }

  async sendMatchNotification(
    notification: NonNullable<
      Awaited<ReturnType<MatchService["createMatch"]>>["notification"]
    >,
  ) {
    try {
      await PushNotificationService.enqueuePushNotification(notification);
    } catch (error) {
      sendError(error);
    }
  }

  /**
   * Every match of a dog with the other dog and the last message, busiest chat
   * first. The Messages tab polls this, so its cost has to depend on this dog's
   * own matches and never on how many messages everybody else has sent.
   *
   * Raw SQL on purpose. Prisma sorts by a relation count by grouping the whole
   * Message table, loads every message of every match to keep one of each, and
   * applies the shadowban by reading every dog and every rejected photo.
   *
   * The count and the last message are two probes per match rather than one pass
   * over all of the dog's messages. The single pass has to sort them, which is
   * several times slower once somebody has thousands.
   */
  static async getMatchesForDog(dogId: string) {
    const rows = await prisma.$queryRaw<MatchRow[]>`
      WITH "DogMatch" AS (
        SELECT
          "Match"."id",
          "Match"."createdAt",
          CASE
            WHEN "Match"."requesterId" = ${dogId} THEN "Match"."responderId"
            ELSE "Match"."requesterId"
          END AS "otherDogId"
        FROM "Match"
        WHERE ("Match"."requesterId" = ${dogId} OR "Match"."responderId" = ${dogId})
        AND "Match"."deletedAt" IS NULL
      ),
      /* Both sides of a match have to be visible. This dog is on all of them, so
         it is checked once here instead of once per match. */
      "VisibleDog" AS (
        SELECT "Dog"."id"
        FROM (
          SELECT "DogMatch"."otherDogId" AS "id" FROM "DogMatch"
          UNION
          SELECT ${dogId}::text
        ) AS "MatchedDog"
        JOIN "Dog" ON "Dog"."id" = "MatchedDog"."id"
        /* Shadowban: at least one approved photo and no rejected one. A dog with
           no photos gets NULL, which hides it too. */
        CROSS JOIN LATERAL (
          SELECT
            bool_or("Image"."status" = ${IMAGE_STATUS.APPROVED}::"ImageStatus")
            AND NOT bool_or("Image"."status" = ${IMAGE_STATUS.REJECTED}::"ImageStatus")
            AS "visible"
          FROM "Image"
          WHERE "Image"."dogId" = "MatchedDog"."id"
        ) AS "Photos"
        WHERE "Dog"."deletedAt" IS NULL
        AND "Dog"."banned" = false
        AND "Photos"."visible"
      )
      SELECT "DogMatch"."id" AS "dogMatchId", "DogMatch"."otherDogId", "LastMessage".*
      FROM "DogMatch"
      JOIN "VisibleDog" ON "VisibleDog"."id" = "DogMatch"."otherDogId"
      /* Deleted messages count towards the order, they are just never shown. */
      CROSS JOIN LATERAL (
        SELECT COUNT(*) AS "count"
        FROM "Message"
        WHERE "Message"."matchId" = "DogMatch"."id"
      ) AS "Messages"
      LEFT JOIN LATERAL (
        SELECT ${MESSAGE_COLUMNS}
        FROM "Message"
        WHERE "Message"."matchId" = "DogMatch"."id"
        AND "Message"."deletedAt" IS NULL
        ORDER BY "Message"."createdAt" DESC, "Message"."id" DESC
        LIMIT 1
      ) AS "LastMessage" ON true
      WHERE EXISTS (SELECT 1 FROM "VisibleDog" WHERE "VisibleDog"."id" = ${dogId})
      /* Ties go to the newest match, then the id, so polls never reshuffle. */
      ORDER BY "Messages"."count" DESC, "DogMatch"."createdAt" DESC, "DogMatch"."id"
    `;

    if (rows.length === 0) return [];

    const dogs = await prisma.dog.findMany({
      where: { id: { in: [dogId, ...rows.map((row) => row.otherDogId)] } },
      select: dogSelect,
    });
    const dogsById = new Map(dogs.map((dog) => [dog.id, dog]));
    const currentDog = dogsById.get(dogId);

    return rows.flatMap(({ dogMatchId, otherDogId, ...message }) => {
      const otherDog = dogsById.get(otherDogId);
      // Only when the row was removed between the two queries.
      if (!currentDog || !otherDog) return [];

      return {
        id: dogMatchId,
        dog: transformDistanceBetweenUserAndDog(otherDog, currentDog.user),
        lastMessage: message.id === null ? undefined : message,
        interest: undefined,
        // TODO: Removed to improve performance, implement a better way later
        // interest: await prisma.interest.findFirst({
        //   where: {
        //     requesterId: dogId,
        //     responderId: otherDog.id,
        //     swipeType: 'MAYBE',
        //     deletedAt: null,
        //   },
        //   select: {
        //     swipeType: true,
        //   },
        //   orderBy: { createdAt: 'desc' },
        // }),
      };
    });
  }
}

export default MatchService;
