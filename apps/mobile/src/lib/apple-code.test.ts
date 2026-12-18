import { passAppleCode, type AppleCodeDeps } from './apple-code';

function harness(storeFails = false): { deps: AppleCodeDeps; calls: string[] } {
  const calls: string[] = [];
  const deps: AppleCodeDeps = {
    store: (code) => {
      calls.push(`store ${code}`);
      return storeFails
        ? Promise.reject(Object.assign(new Error('x'), { code: 'functions/network' }))
        : Promise.resolve();
    },
    report: (error) => {
      calls.push(`report ${(error as { code: string }).code}`);
    },
  };
  return { deps, calls };
}

describe('passAppleCode', () => {
  it('sends the code to the server', async () => {
    const { deps, calls } = harness();
    await passAppleCode(deps, 'c1', false);
    await passAppleCode(deps, 'c2', true);
    expect(calls).toEqual(['store c1', 'store c2']);
  });

  it('reports and ignores a failure while signing in or linking', async () => {
    const { deps, calls } = harness(true);
    await passAppleCode(deps, 'c1', false);
    expect(calls).toEqual(['store c1', 'report functions/network']);
  });

  it('reports and rethrows a failure at deletion, so nothing is deleted', async () => {
    const { deps, calls } = harness(true);
    await expect(passAppleCode(deps, 'c1', true)).rejects.toMatchObject({
      code: 'functions/network',
    });
    expect(calls).toEqual(['store c1', 'report functions/network']);
  });

  it('has nothing to send without a code, and refuses at deletion', async () => {
    const { deps, calls } = harness();
    await passAppleCode(deps, null, false);
    await expect(passAppleCode(deps, null, true)).rejects.toMatchObject({
      code: 'functions/no-code',
    });
    expect(calls).toEqual([]);
  });
});
