import { expect, it, vi } from 'vitest';
import { openScale } from './connection';
import { fakeScale, POURING } from './fakeScale.testing';

const open = (scale: ReturnType<typeof fakeScale>) => openScale(scale.device, { bytes: vi.fn(), drop: vi.fn() }, new AbortController().signal);

it('writes one at a time, and a failed write does not stop the next', async () => {
  const scale = fakeScale();
  const link = await open(scale);
  const answers: { resolve: () => void; reject: (err: Error) => void }[] = [];
  scale.command.writeValueWithResponse.mockImplementation(() => new Promise((resolve, reject) => answers.push({ resolve: () => resolve(undefined), reject })));
  const first = link.write(new Uint8Array([1]));
  const second = link.write(new Uint8Array([2]));
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  answers[0]!.reject(new Error('busy'));
  await expect(first).rejects.toThrow('busy');
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  answers[1]!.resolve();
  await second;
  expect(scale.command.writeValueWithResponse.mock.calls.map(([bytes]) => [...bytes])).toEqual([[1], [2]]);
});

it('writes without a response where that is all the scale offers', async () => {
  const scale = fakeScale();
  scale.command.properties.write = false;
  await (await open(scale)).write(new Uint8Array([1]));
  expect(scale.command.writeValueWithoutResponse).toHaveBeenCalledOnce();
  expect(scale.command.writeValueWithResponse).not.toHaveBeenCalled();
});

// Chrome ignores disconnect() until the connection is made, so a try that was
// given up on can still connect.
function slowConnect(scale: ReturnType<typeof fakeScale>) {
  const connect = scale.gatt.connect.getMockImplementation()!;
  const answers: (() => void)[] = [];
  scale.gatt.connect.mockImplementation(async () => {
    await new Promise<void>((resolve) => answers.push(resolve));
    return connect();
  });
  return answers;
}

it('BT-SCALE-10: a try given up on disconnects if it connects after all', async () => {
  const scale = fakeScale();
  const answers = slowConnect(scale);
  const giveUp = new AbortController();
  const going = openScale(scale.device, { bytes: vi.fn(), drop: vi.fn() }, giveUp.signal);
  giveUp.abort();
  scale.gatt.disconnect.mockClear();
  answers[0]!();
  await expect(going).rejects.toThrow();
  expect(scale.gatt.disconnect).toHaveBeenCalledOnce();
  expect(scale.weight.startNotifications).not.toHaveBeenCalled();
});

it('BT-SCALE-10: a try given up on leaves a newer connection to the same scale alone', async () => {
  const scale = fakeScale();
  const answers = slowConnect(scale);
  const giveUp = new AbortController();
  const old = openScale(scale.device, { bytes: vi.fn(), drop: vi.fn() }, giveUp.signal);
  giveUp.abort();
  const bytes = vi.fn();
  const newer = openScale(scale.device, { bytes, drop: vi.fn() }, new AbortController().signal);
  scale.gatt.disconnect.mockClear();
  answers[1]!();
  await newer;
  answers[0]!();
  await expect(old).rejects.toThrow();
  expect(scale.gatt.disconnect).not.toHaveBeenCalled();
  scale.send(POURING);
  expect(bytes).toHaveBeenCalledOnce();
});
