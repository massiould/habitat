/** La signature TENANT de ce locataire ; avec un seul locataire, une signature sans locataire désigné (bail repris) compte. */
export function tenantSignature<S extends { role: string; userId: string | null }>(sigs: S[], userId: string | null, single: boolean): S | undefined {
  const tenant = sigs.filter((s) => s.role === "TENANT");
  return tenant.find((s) => userId !== null && s.userId === userId) ?? (single ? tenant.find((s) => s.userId === null) : undefined);
}
