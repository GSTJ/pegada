import { TRPCError } from "@trpc/server";

/**
 * Errors the product raises on purpose — a rejected login, a hit rate limit —
 * as opposed to a bug. The client branches on `error_code`, so every subclass
 * carries one, and every subclass sets `name`: `instanceof` does not survive
 * the tRPC serialization boundary, the name does.
 */
export class IntentionalError extends TRPCError {
  constructor(...args: ConstructorParameters<typeof TRPCError>) {
    super(...args);
    this.name = "IntentionalError";
  }
}

export class OTPRequiredError extends IntentionalError {
  static message = "OTP required";
  static error_code = "OTP_REQUIRED";
  error_code = OTPRequiredError.error_code;

  constructor() {
    super({
      code: "UNAUTHORIZED",
      message: OTPRequiredError.message,
    });

    this.name = "OTPRequiredError";
  }
}

export class InvalidOTPCodeError extends IntentionalError {
  static message = "Invalid OTP code";
  static error_code = "INVALID_OTP_CODE";
  error_code = InvalidOTPCodeError.error_code;

  constructor() {
    super({
      code: "UNAUTHORIZED",
      message: InvalidOTPCodeError.message,
    });

    this.name = "InvalidOTPCodeError";
  }
}

export class LikeLimitReachedError extends IntentionalError {
  likeLimitResetAt: Date;
  /**
   * The allowance that was just used up. It travels with the error because the
   * server decides it from an environment variable, so a build that hardcoded
   * the old number would otherwise tell someone they liked ten dogs on a day
   * they were allowed twenty five. Optional so a client reading a payload from
   * a server that predates the field can fall back to the shipped default.
   */
  likeLimit?: number;

  static message = "You have reached the like limit";
  static error_code = "LIKE_LIMIT_REACHED";
  error_code = LikeLimitReachedError.error_code;

  constructor({
    likeLimit,
    likeLimitResetAt,
  }: {
    likeLimit?: number;
    likeLimitResetAt: Date;
  }) {
    super({
      code: "TOO_MANY_REQUESTS",
      message: LikeLimitReachedError.message,
    });

    this.name = "LikeLimitReachedError";
    this.likeLimitResetAt = likeLimitResetAt;
    this.likeLimit = likeLimit;
  }
}

export class PremiumRequiredError extends IntentionalError {
  static message = "This is a Premium feature.";
  static error_code = "PREMIUM_REQUIRED";
  error_code = PremiumRequiredError.error_code;

  constructor() {
    super({
      code: "FORBIDDEN",
      message: PremiumRequiredError.message,
    });

    this.name = "PremiumRequiredError";
  }
}

/**
 * Why a rewind was refused, for the app to say so: `match` is a swipe that made
 * (or unmade) a match, which has to be unmatched instead; `expired` is a swipe
 * older than the window; `not_latest` is one that is no longer the latest.
 */
export type SwipeUndoRefusal = "expired" | "match" | "not_latest";

export class SwipeUndoNotAllowedError extends IntentionalError {
  reason: SwipeUndoRefusal;

  static message = "This swipe can't be undone.";
  static error_code = "SWIPE_UNDO_NOT_ALLOWED";
  error_code = SwipeUndoNotAllowedError.error_code;

  constructor(reason: SwipeUndoRefusal) {
    super({
      code: "PRECONDITION_FAILED",
      message: SwipeUndoNotAllowedError.message,
    });

    this.name = "SwipeUndoNotAllowedError";
    this.reason = reason;
  }
}

export class AccountBlockedError extends IntentionalError {
  static message = "This account is blocked.";
  static error_code = "ACCOUNT_BLOCKED";
  error_code = AccountBlockedError.error_code;

  constructor() {
    super({
      code: "FORBIDDEN",
      message: AccountBlockedError.message,
    });

    this.name = "AccountBlockedError";
  }
}

export class DogProfileRequiredError extends IntentionalError {
  static message = "Create your dog profile to continue.";
  static error_code = "DOG_PROFILE_REQUIRED";
  error_code = DogProfileRequiredError.error_code;

  constructor() {
    super({
      code: "PRECONDITION_FAILED",
      message: DogProfileRequiredError.message,
    });
    this.name = "DogProfileRequiredError";
  }
}

export class DogUnavailableError extends IntentionalError {
  static message = "This profile is unavailable.";
  static error_code = "DOG_UNAVAILABLE";
  error_code = DogUnavailableError.error_code;

  constructor() {
    super({
      code: "NOT_FOUND",
      message: DogUnavailableError.message,
    });

    this.name = "DogUnavailableError";
  }
}

export class UploadLimitReachedError extends IntentionalError {
  static message = "Too many photo uploads. Try again later.";
  static error_code = "UPLOAD_LIMIT_REACHED";
  error_code = UploadLimitReachedError.error_code;

  constructor() {
    super({
      code: "TOO_MANY_REQUESTS",
      message: UploadLimitReachedError.message,
    });

    this.name = "UploadLimitReachedError";
  }
}

export class InvalidUploadGrantError extends IntentionalError {
  static message = "This photo upload has expired. Try uploading it again.";
  static error_code = "INVALID_UPLOAD_GRANT";
  error_code = InvalidUploadGrantError.error_code;

  constructor() {
    super({
      code: "BAD_REQUEST",
      message: InvalidUploadGrantError.message,
    });

    this.name = "InvalidUploadGrantError";
  }
}
