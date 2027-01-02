import assert from "node:assert/strict";

import { configureProcess } from "@sincpro/client-framework";
import { Connectivity, type Network } from "@sincpro/client-framework/device";
import {
  memoryLogger,
  type MemoryNetwork,
  memoryNetwork,
} from "@sincpro/client-framework/testing";
import { afterEach, beforeEach, test, vi } from "vitest";

beforeEach(() => {
  configureProcess();
  vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

/** A server that answers what the test says, and how many times it was asked. */
function serverThat(answers: () => Promise<boolean>) {
  const asked = vi.fn(answers);
  return { serverAnswers: asked, asked };
}

/** What whoever watches was told, in order. */
function watching(connectivity: Connectivity): { told: boolean[]; stop: () => void } {
  const told: boolean[] = [];
  return { told, stop: connectivity.watch((online) => told.push(online)) };
}

const settled = () => vi.advanceTimersByTimeAsync(0);

test("a network whose server does not answer is no internet, and it is told once", async () => {
  let answers = false;
  const { serverAnswers } = serverThat(async () => answers);
  const network = memoryNetwork();
  const connectivity = new Connectivity(network, { serverAnswers });
  assert.equal(connectivity.online, true, "until somebody asks, nobody is kept waiting");

  const { told, stop } = watching(connectivity);
  await settled();
  assert.equal(connectivity.online, false);
  network.change({ connected: true, kind: "cellular" });
  await settled();
  assert.deepEqual(told, [false], "still none: nothing new to tell");

  answers = true;
  network.change({ connected: true, kind: "wifi" });
  await settled();
  assert.deepEqual(told, [false, true]);
  stop();
});

test("without a network there is nothing to ask the server", async () => {
  const { serverAnswers, asked } = serverThat(async () => true);
  const connectivity = new Connectivity(memoryNetwork({ connected: false }), {
    serverAnswers,
  });
  assert.equal(await connectivity.check(), false);
  assert.equal(asked.mock.calls.length, 0);
});

test("with no server to ask, the platform's word is enough", async () => {
  const network = memoryNetwork();
  const connectivity = new Connectivity(network);
  assert.equal(await connectivity.check(), true);
  network.change({ connected: false });
  assert.equal(await connectivity.check(), false);
});

test("a server that cannot be asked, or does not answer in time, is no internet", async () => {
  const refused = new Connectivity(memoryNetwork(), {
    serverAnswers: async () => {
      throw new Error("no route to host");
    },
  });
  assert.equal(await refused.check(), false);

  const silent = new Connectivity(memoryNetwork(), {
    serverAnswers: () => new Promise<boolean>(() => {}),
  });
  const answer = silent.check();
  await vi.advanceTimersByTimeAsync(9_999);
  assert.equal(silent.online, true, "still being asked");
  await vi.advanceTimersByTimeAsync(1);
  assert.equal(await answer, false);
});

test("a server that comes back is found out by asking: no platform tells it", async () => {
  let answers = false;
  const { serverAnswers, asked } = serverThat(async () => answers);
  const connectivity = new Connectivity(memoryNetwork(), {
    serverAnswers,
    askAgainAfter: 1_000,
  });
  const { told, stop } = watching(connectivity);
  await settled();
  await vi.advanceTimersByTimeAsync(1_000);
  assert.equal(asked.mock.calls.length, 2);

  answers = true;
  await vi.advanceTimersByTimeAsync(1_000);
  assert.deepEqual(told, [false, true]);
  await vi.advanceTimersByTimeAsync(60_000);
  assert.equal(asked.mock.calls.length, 3, "once it answers, nobody keeps asking");
  stop();
});

test("a change while it is being asked is asked again, before anything is told", async () => {
  let answer: (online: boolean) => void = () => {};
  const network = memoryNetwork();
  const connectivity = new Connectivity(network, {
    serverAnswers: () => new Promise<boolean>((resolve) => (answer = resolve)),
  });
  const { told, stop } = watching(connectivity);
  await settled();
  // The server answered over the network that has just gone.
  network.change({ connected: false });
  answer(true);
  await settled();
  assert.deepEqual(told, [false]);
  assert.equal(connectivity.online, false);
  stop();
});

test("who asks while it is being asked shares the answer", async () => {
  const { serverAnswers, asked } = serverThat(async () => true);
  const connectivity = new Connectivity(memoryNetwork(), { serverAnswers });
  const answers = await Promise.all([connectivity.check(), connectivity.check()]);
  assert.deepEqual(answers, [true, true]);
  assert.equal(asked.mock.calls.length, 1);
  await connectivity.check();
  assert.equal(asked.mock.calls.length, 2, "asked again, it is asked again");
});

test("with nobody watching, the platform is left alone and the server is not asked", async () => {
  const listening = new Set<() => void>();
  const network: Network = {
    read: () => ({ connected: true }),
    watch(listener) {
      listening.add(listener);
      return () => void listening.delete(listener);
    },
  };
  const { serverAnswers, asked } = serverThat(async () => false);
  const connectivity = new Connectivity(network, { serverAnswers, askAgainAfter: 1_000 });
  const first = watching(connectivity);
  const second = watching(connectivity);
  await settled();
  assert.equal(listening.size, 1, "one line to the platform, whoever many watch");
  first.stop();
  first.stop(); // Asked twice, it stops only its own.
  assert.equal(listening.size, 1);
  second.stop();
  assert.equal(listening.size, 0);
  await vi.advanceTimersByTimeAsync(10_000);
  assert.equal(asked.mock.calls.length, 1);
});

test("the same listener may watch twice, and each stops its own", async () => {
  const network: MemoryNetwork = memoryNetwork();
  const connectivity = new Connectivity(network);
  const told: boolean[] = [];
  const listener = (online: boolean) => void told.push(online);
  const stopFirst = connectivity.watch(listener);
  connectivity.watch(listener);
  stopFirst();
  await settled();
  network.change({ connected: false });
  await settled();
  assert.deepEqual(told, [false]);
});

test("a listener that fails does not keep the others from hearing it", async () => {
  const lines = memoryLogger();
  configureProcess({ logger: { engine: lines } });
  const network = memoryNetwork();
  const connectivity = new Connectivity(network);
  connectivity.watch(() => {
    throw new Error("the screen is gone");
  });
  const { told } = watching(connectivity);
  await settled();
  network.change({ connected: false });
  await settled();
  assert.deepEqual(told, [false]);
  assert.deepEqual(
    lines.records.map(({ level, message }) => ({ level, message })),
    [{ level: "error", message: "A listener of the connection failed" }],
  );
});

test("a platform that cannot say whether there is a network leaves it to the server", async () => {
  const lines = memoryLogger();
  configureProcess({ logger: { engine: lines } });
  const mute: Network = {
    read: async () => {
      throw new Error("the network module is not linked");
    },
    watch: () => () => {},
  };
  assert.equal(
    await new Connectivity(mute, { serverAnswers: async () => false }).check(),
    false,
  );
  assert.equal(await new Connectivity(mute).check(), true);
  assert.equal(lines.records[0]?.level, "warn");
});

test("who comes back to watch is not told what was read while nobody was", async () => {
  const readings: ((connected: boolean) => void)[] = [];
  const slow: Network = {
    read: () =>
      new Promise((resolve) => readings.push((connected) => resolve({ connected }))),
    watch: () => () => {},
  };
  const connectivity = new Connectivity(slow);
  watching(connectivity).stop();
  // It came back while nobody watched, and the first reading is still on its way.
  const { told, stop } = watching(connectivity);
  readings[0]?.(false);
  await settled();
  readings[1]?.(true);
  await settled();
  assert.equal(connectivity.online, true);
  assert.deepEqual(told, []);
  stop();
});

test("a change that comes while the last one is being told is another", async () => {
  const network = memoryNetwork();
  const connectivity = new Connectivity(network);
  const told: boolean[] = [];
  const stop = connectivity.watch((online) => {
    told.push(online);
    if (!online) network.change({ connected: true });
  });
  await settled();
  network.change({ connected: false });
  await settled();
  assert.deepEqual(told, [false, true]);
  stop();
});
