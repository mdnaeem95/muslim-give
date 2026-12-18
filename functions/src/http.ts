/** The part of a `fetch` answer the server calls read, so they are tested without a network. */
export interface HttpResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly json: () => Promise<unknown>;
}

export interface HttpInit {
  readonly method: 'GET' | 'POST';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

/** The part of `fetch` the server calls need; Node's own `fetch` fits it. */
export type HttpFetch = (url: string, init: HttpInit) => Promise<HttpResponse>;
