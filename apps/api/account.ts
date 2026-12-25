import { AsyncLocalStorage } from "node:async_hooks";
import { local } from "./profile.ts";

// Account 1 is reserved before registration, including on a fresh install.
export const originalAccount = 1;
const context = new AsyncLocalStorage<number>();
export function asAccount<T>(id: number, action: () => T): T {
  if (!Number.isSafeInteger(id) || id < 1) throw Error("Cuenta inválida");
  return context.run(id, action);
}
export function accountId() {
  const id = context.getStore();
  if (id) return id;
  if (!local.privateMode) return originalAccount;
  throw Error("Falta una cuenta autenticada");
}
