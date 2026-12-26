import { once } from 'node:events';
import { createServer } from 'node:http';
import Stripe from 'stripe';

type Resource = { id: string; [key: string]: unknown };
type Call = { method: string; path: string; params: URLSearchParams };
type Reply = { status: number; body: unknown };

function id(value: unknown) {
  return typeof value === 'string' ? value : (value as Resource | null)?.id;
}

function invalid(param: string) {
  return { status: 400, body: { error: {
    type: 'invalid_request_error', param, message: 'Invalid or missing ' + param,
  } } };
}

function missing(param: string, status = 404) {
  return { status, body: { error: {
    type: 'invalid_request_error', code: 'resource_missing', param, message: 'No such ' + param,
  } } };
}

export async function startFakeStripe() {
  const sessions = new Map<string, Resource>();
  const subscriptions = new Map<string, Resource>();
  const invoices = new Map<string, Resource>();
  const lines = new Map<string, Resource[]>();
  const prices = new Map<string, Resource>();
  const deletedCustomers = new Set<string>();
  const replies = new Map<string, Reply>();
  const calls: Call[] = [];
  let sequence = 0;

  function route({ method, path, params }: Call): Reply {
    function list(rows: Resource[]) {
      const start = rows.findIndex(row => row.id === params.get('starting_after')) + 1;
      const data = rows.slice(start, start + Math.min(fake.pageSize, Number(params.get('limit') ?? 10)));
      return { status: 200, body: { object: 'list', url: path, data, has_more: start + data.length < rows.length } };
    }

    if (path === '/v1/checkout/sessions') {
      if (method === 'GET') {
        const sub = params.get('subscription');
        return list([...sessions.values()].reverse().filter(s => !sub || id(s.subscription) === sub));
      }
      const customer = params.get('customer');
      if (customer && deletedCustomers.has(customer)) return missing('customer', 400);
      if (params.get('mode') !== 'subscription') return invalid('mode');
      if (!params.get('line_items[0][price]')) return invalid('line_items[0][price]');
      if (!params.get('success_url')) return invalid('success_url');
      const key = 'cs_fake_' + ++sequence;
      const session = {
        id: key, object: 'checkout.session', customer, subscription: null, status: 'open',
        url: fake.baseUrl + '/pay/' + key, success_url: params.get('success_url'), cancel_url: params.get('cancel_url'),
      };
      sessions.set(key, session);
      return { status: 200, body: session };
    }
    if (path === '/v1/billing_portal/sessions' && method === 'POST') {
      const customer = params.get('customer');
      if (!customer) return invalid('customer');
      if (deletedCustomers.has(customer)) return missing('customer', 400);
      const key = 'bps_fake_' + ++sequence;
      const portal = { id: key, customer, return_url: params.get('return_url'),
        url: fake.baseUrl + '/portal/' + key };
      portals.set(key, portal);
      return { status: 200, body: portal };
    }
    if (path === '/v1/invoices') {
      const sub = params.get('subscription');
      const status = params.get('status');
      return list([...invoices.values()].reverse().filter(invoice => {
        const parent = invoice.parent as { subscription_details?: { subscription: unknown } } | null;
        return (!status || invoice.status === status) && (!sub || id(parent?.subscription_details?.subscription) === sub);
      }));
    }
    const [, , kind, key, action] = path.split('/');
    if (kind === 'invoices' && action === 'lines' && invoices.has(key)) return list(lines.get(key) ?? []);
    if (kind === 'checkout' && key === 'sessions') {
      const session = sessions.get(action);
      if (!session) return missing('session');
      if (method === 'POST' && path.endsWith('/expire')) {
        if (session.status !== 'open') return { status: 400, body: { error: { message: 'Session is not open' } } };
        Object.assign(session, { status: 'expired', url: null });
      }
      return { status: 200, body: session };
    }
    const resources: Record<string, Map<string, Resource>> = { subscriptions, prices, invoices };
    const body = resources[kind]?.get(key);
    return body ? { status: 200, body } : missing('id');
  }

  const portals = new Map<string, Resource>();
  const server = createServer(async (req, res) => {
    const { pathname: path, searchParams: params } = new URL(req.url!, 'http://localhost');
    let form = '';
    for await (const chunk of req) form += chunk;
    new URLSearchParams(form).forEach((value, key) => params.append(key, value));
    const call = { method: req.method!, path, params };
    calls.push(call);
    // Snapshot before a test holds a response while newer requests complete.
    const key = call.method === 'POST' && req.headers['idempotency-key'];
    const cached = typeof key === 'string' ? replies.get(key) : undefined;
    const reply = structuredClone(cached ?? route(call));
    if (typeof key === 'string' && !cached && reply.status === 200) replies.set(key, structuredClone(reply));
    const { status, body } = await fake.respond(call, reply);
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing fake Stripe port');
  const { port } = address;
  const fake = {
    sessions, subscriptions, invoices, lines, prices, portals, deletedCustomers, calls, port,
    pageSize: 10,
    baseUrl: 'http://127.0.0.1:' + port,
    client: new Stripe('sk_test_fake', { host: '127.0.0.1', protocol: 'http', port }),
    respond: async (_call: Call, reply: Reply): Promise<Reply> => reply,
    async close() {
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    },
  };
  return fake;
}
