/**
 * How long this computes, in milliseconds. Not how long it takes: on a computer that is
 * busy with other tests that is many times longer, whatever it is that is tested.
 */
export function computing(what: () => unknown): number {
  const before = process.cpuUsage();
  what();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
}
