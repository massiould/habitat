/** Session partagée : les tests la branchent avec vi.mock("@/lib/session", ...). */
export const session: { userId?: string; role?: "OWNER" | "TENANT" } = {};
