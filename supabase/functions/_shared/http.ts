export function cors(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': Deno.env.get('LD_APP_ORIGIN') ?? '',
    'Access-Control-Allow-Headers': 'content-type, x-ld-session',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  };
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(), 'content-type': 'application/json' } });
}

export function preflight(req: Request): Response | null {
  return req.method === 'OPTIONS' ? new Response(null, { status: 204, headers: cors() }) : null;
}

export function redirect(url: string): Response {
  return new Response(null, { status: 302, headers: { Location: url } });
}
