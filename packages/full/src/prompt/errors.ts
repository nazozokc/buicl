/** Raised when input ends or the user interrupts a prompt. */
export class PromptCancelledError extends Error {
  constructor(message = "prompt cancelled") {
    super(message);
    this.name = "PromptCancelledError";
  }
}
