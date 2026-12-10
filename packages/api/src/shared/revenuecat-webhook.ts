import { sendError } from "../errors/errors";
import PaymentService from "../services/payment-service";

/**
 * Runs one authenticated RevenueCat delivery and says what to answer.
 *
 * The status is the retry contract, and RevenueCat's contract is blunt: it
 * retries any response that is not a 200, up to five times over about 80
 * minutes. A 4xx is retried too. So:
 *
 * - `200`: handled, including events that deliberately change nothing.
 * - `400`: the body is not a webhook payload. RevenueCat will still retry it
 *   (it retries every non-200), and every retry gets the same answer. The 400
 *   keeps a malformed body from being reported as handled, and costs five
 *   cheap calls.
 * - `500`: something on our side broke while handling a well formed event. The
 *   retry is the point: a transient database failure must not drop a purchase.
 *   Every handler step is idempotent under the ordering mark, so the retry is
 *   safe.
 *
 * Lives outside the route file so it can be tested without a Next.js request.
 */
export const processRevenueCatWebhook = async (
  body: unknown,
): Promise<200 | 400 | 500> => {
  const event =
    typeof body === "object" && body !== null && "event" in body
      ? body.event
      : undefined;

  if (
    typeof event !== "object" ||
    event === null ||
    !("type" in event) ||
    typeof event.type !== "string"
  ) {
    return 400;
  }

  try {
    await new PaymentService().handleRevenueCatEvent(
      body as Parameters<PaymentService["handleRevenueCatEvent"]>[0],
    );

    return 200;
  } catch (error) {
    sendError(error, {
      scope: "revenuecat-webhook",
      revenueCatEventId: "id" in event ? event.id : undefined,
      revenueCatEventType: event.type,
    });

    return 500;
  }
};
