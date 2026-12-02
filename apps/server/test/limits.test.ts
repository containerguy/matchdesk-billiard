import type { ServerMessage } from "@bandenduell/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionGate, clientIp } from "../src/gate";
import { Hub, type Connection } from "../src/hub";

class FakeConn implements Connection {
  messages: ServerMessage[] = [];
  send(m: ServerMessage) {
    this.messages.push(m);
  }
  count(t: ServerMessage["t"]) {
    return this.messages.filter((m) => m.t === t).length;
  }
  lastError() {
    const m = [...this.messages].reverse().find((x) => x.t === "error");
    return m?.t === "error" ? m.message : null;
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("Schutz vor Überlastung", () => {
  it("legt bei wiederholtem hello auf derselben Verbindung keinen zweiten Spieler an", () => {
    const hub = new Hub();
    const conn = new FakeConn();
    const first = hub.hello(conn, "Mallory")!;
    for (let i = 0; i < 50; i++) expect(hub.hello(conn, `Geist ${i}`)).toBe(first);
    expect(hub.lobbySnapshot().online).toEqual([{ id: first.id, name: "Mallory", status: "lobby" }]);
    hub.disconnect(first, conn);
    expect(hub.lobbySnapshot().online).toHaveLength(0);
  });

  it("erlaubt nach einem fehlgeschlagenen hello einen neuen Versuch", () => {
    const hub = new Hub();
    const conn = new FakeConn();
    expect(hub.hello(conn, "   ")).toBeNull();
    expect(hub.hello(conn, "Mia")?.name).toBe("Mia");
  });

  it("nimmt über der Obergrenze niemanden mehr an, getrennte Spieler machen Platz", () => {
    const hub = new Hub();
    hub.maxPlayers = 3;
    const conns = [new FakeConn(), new FakeConn(), new FakeConn()];
    const players = conns.map((c, i) => hub.hello(c, `Spieler ${i}`)!);
    const late = new FakeConn();
    expect(hub.hello(late, "Zu spät")).toBeNull();
    expect(late.lastError()).toMatch(/voll/);

    hub.disconnect(players[0]!, conns[0]!);
    const next = new FakeConn();
    expect(hub.hello(next, "Nachrücker")).not.toBeNull();
    expect(hub.lobbySnapshot().online.map((p) => p.name)).toEqual(["Spieler 1", "Spieler 2", "Nachrücker"]);
    // Der verdrängte Spieler ist vergessen, sein Token gilt nicht mehr
    const back = new FakeConn();
    expect(hub.hello(back, "Spieler 0", players[0]!.token)).toBeNull();
  });

  it("bündelt Lobby-Rundsendungen", () => {
    vi.useFakeTimers();
    const hub = new Hub();
    hub.throttleLobby(250);
    const first = new FakeConn();
    hub.hello(first, "Erste");
    expect(first.count("lobby")).toBe(1);
    for (let i = 0; i < 20; i++) hub.hello(new FakeConn(), `Gast ${i}`);
    expect(first.count("lobby")).toBe(1);
    vi.advanceTimersByTime(250);
    expect(first.count("lobby")).toBe(2);
    const lobby = first.messages.at(-1);
    expect(lobby?.t === "lobby" && lobby.online.length).toBe(21);
  });
});

describe("Verbindungen je Adresse", () => {
  it("lässt nur die erlaubte Zahl gleichzeitig zu", () => {
    const gate = new ConnectionGate(2);
    expect(gate.enter("1.2.3.4")).toBe(true);
    expect(gate.enter("1.2.3.4")).toBe(true);
    expect(gate.enter("1.2.3.4")).toBe(false);
    expect(gate.enter("5.6.7.8")).toBe(true);
    gate.leave("1.2.3.4");
    expect(gate.enter("1.2.3.4")).toBe(true);
  });

  it("ist mit 0 ausgeschaltet", () => {
    const gate = new ConnectionGate(0);
    for (let i = 0; i < 100; i++) expect(gate.enter("1.2.3.4")).toBe(true);
  });

  it("nimmt hinter einem Proxy den letzten Eintrag aus X-Forwarded-For", () => {
    const req = (xff?: string) => ({ headers: xff ? { "x-forwarded-for": xff } : {}, socket: { remoteAddress: "10.0.0.1" } }) as never;
    expect(clientIp(req("6.6.6.6, 203.0.113.7"), true)).toBe("203.0.113.7");
    expect(clientIp(req("203.0.113.7"), false)).toBe("10.0.0.1");
    expect(clientIp(req(), true)).toBe("10.0.0.1");
  });
});
