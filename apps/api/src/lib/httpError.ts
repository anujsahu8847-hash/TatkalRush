// An error that already knows its HTTP status. Services throw it; the error handler turns it into JSON.
// Example: throw new HttpError(401, 'WRONG_OTP', 'OTP is incorrect')
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
