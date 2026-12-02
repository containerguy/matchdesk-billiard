import type { IncomingMessage } from "node:http";

/**
 * Adresse des Besuchers. Hinter einem Reverse Proxy (`trustProxy`) zählt der letzte Eintrag in
 * X-Forwarded-For: den hängt der Proxy selbst an, frühere Einträge kann der Besucher frei erfinden.
 */
export function clientIp(req: Pick<IncomingMessage, "headers" | "socket">, trustProxy: boolean): string {
  if (trustProxy) {
    const header = req.headers["x-forwarded-for"];
    const last = (Array.isArray(header) ? header.join(",") : (header ?? ""))
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .at(-1);
    if (last) return last;
  }
  return req.socket.remoteAddress ?? "unbekannt";
}

/** Begrenzt gleichzeitige Verbindungen je Adresse. `max` 0 schaltet die Grenze aus. */
export class ConnectionGate {
  private open = new Map<string, number>();

  constructor(private max: number) {}

  /** Zählt eine neue Verbindung; `false`, wenn die Adresse schon an der Grenze ist. */
  enter(ip: string): boolean {
    if (this.max <= 0) return true;
    const count = this.open.get(ip) ?? 0;
    if (count >= this.max) return false;
    this.open.set(ip, count + 1);
    return true;
  }

  leave(ip: string) {
    const count = this.open.get(ip);
    if (count === undefined) return;
    if (count <= 1) this.open.delete(ip);
    else this.open.set(ip, count - 1);
  }
}
