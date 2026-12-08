/** URL of the current school logo; ?v= changes when a new logo is uploaded so browsers fetch it again. */
export function logoUrl(school: { logoFileId: string | null } | null | undefined): string | null {
  return school?.logoFileId ? `/school-logo?v=${school.logoFileId}` : null;
}
