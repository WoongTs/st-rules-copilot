import { createContext, useContext, type ReactNode } from "react";
import type { ApplyReview } from "./apply-contract";

export interface ReviewTransport {
  request(path: string, body?: unknown): Promise<ApplyReview>;
  recall(key: string): string | null;
  remember(key: string, id?: string): void;
}
const Context = createContext<ReviewTransport | null>(null);
export function ReviewTransportProvider({transport, children}: {transport:ReviewTransport;children:ReactNode}) {
  return <Context.Provider value={transport}>{children}</Context.Provider>;
}
export function useReviewTransport() {
  const transport = useContext(Context);
  if (!transport) throw new Error("편집기 적용 연결이 없습니다.");
  return transport;
}
