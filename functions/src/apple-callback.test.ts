import { handleAppleCallback, type CallbackConfig } from './apple-callback.js';

const config: CallbackConfig = { androidPackage: 'sg.example.app', scheme: 'examplescheme' };
const tail = '#Intent;package=sg.example.app;scheme=examplescheme;end';

describe('handleAppleCallback', () => {
  it('hands the code and token back to the app, named by package and scheme', () => {
    const outcome = handleAppleCallback(
      { state: 's1', code: 'c.1', id_token: 'a.b.c', user: '{"name":"ignored"}' },
      config,
    );
    expect(outcome).toEqual({
      status: 302,
      location: `intent://callback?state=s1&code=c.1&id_token=a.b.c${tail}`,
    });
  });

  it('hands back only the error when the person cancelled or Apple refused', () => {
    expect(handleAppleCallback({ state: 's1', error: 'user_cancelled_authorize' }, config)).toEqual(
      {
        status: 302,
        location: `intent://callback?state=s1&error=user_cancelled_authorize${tail}`,
      },
    );
  });

  it('encodes what it forwards, so nothing can add parameters or leave the link', () => {
    const outcome = handleAppleCallback({ state: 's&x=1', code: 'c#d', id_token: 'a b' }, config);
    expect(outcome).toEqual({
      status: 302,
      location: `intent://callback?state=s%26x%3D1&code=c%23d&id_token=a+b${tail}`,
    });
  });

  it('never takes the destination from the request', () => {
    const outcome = handleAppleCallback(
      { state: 's1', code: 'c', id_token: 't', package: 'evil.app', scheme: 'evil' },
      config,
    );
    expect(outcome).toEqual({
      status: 302,
      location: `intent://callback?state=s1&code=c&id_token=t${tail}`,
    });
  });

  it("answers 400 for anything that is not Apple's answer to the app's request", () => {
    const bad: unknown[] = [
      null,
      'text',
      {},
      { code: 'c', id_token: 't' },
      { state: '', code: 'c', id_token: 't' },
      { state: 's'.repeat(257), code: 'c', id_token: 't' },
      { state: 's1' },
      { state: 's1', code: 'c' },
      { state: 's1', id_token: 't' },
      { state: 's1', code: 5, id_token: 't' },
      { state: 's1', code: 'c'.repeat(4097), id_token: 't' },
      { state: 's1', code: 'c', id_token: 't'.repeat(8193) },
      { state: 's1', error: 'e'.repeat(65) },
    ];
    for (const body of bad) expect(handleAppleCallback(body, config)).toEqual({ status: 400 });
  });
});
