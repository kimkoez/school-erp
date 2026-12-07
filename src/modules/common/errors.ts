/** Business-rule violation with a stable code; messages are shown to staff (UI translates by code). */
export class DomainError extends Error {
  constructor(public readonly code: string, message: string, public readonly details?: unknown) {
    super(message);
    this.name = "DomainError";
  }
}
export class PermissionDenied extends DomainError {
  constructor(permission: string) {
    super("PERMISSION_DENIED", `Missing permission: ${permission}`);
  }
}
