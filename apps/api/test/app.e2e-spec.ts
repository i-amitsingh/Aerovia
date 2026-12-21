import { createHmac, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request, { type Response } from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';

const account = {
  firstName: 'Test',
  lastName: 'Traveller',
  email: randomUUID() + '@example.com',
  password: randomUUID(),
};
const auth = '/api/v1/auth/';
function cookies(res: Response) {
  return (res.headers['set-cookie'] as unknown as string[])
    .map((item) => item.split(';')[0])
    .join('; ');
}

describe('HTTP API with Postgres and Redis', () => {
  let app: INestApplication;
  let db: PrismaService;
  let token: string;
  let csrf: string;
  const http = () => request(app.getHttpServer());
  const post = (route: string, session = '') =>
    http()
      .post(auth + route)
      .set('Cookie', csrf + '; ' + session)
      .set('X-CSRF-Token', token);

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication({ rawBody: true });
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    const redis = app.get(RedisService).client;
    if (redis.status !== 'ready')
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Redis did not become ready')), 3000);
        redis.once('ready', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    const res = await http()
      .get(auth + 'csrf')
      .expect(200);
    token = res.body.data.token;
    csrf = cookies(res);
  });

  afterAll(async () => {
    try {
      await db?.user.deleteMany({ where: { email: account.email } });
    } finally {
      await app?.close();
    }
  });

  it('authenticates Razorpay notifications over the exact raw bytes and rejects unsigned calls', async () => {
    const secret = randomUUID();
    const config = app.get(ConfigService);
    const old = config.get('RAZORPAY_WEBHOOK_SECRET');
    config.set('RAZORPAY_WEBHOOK_SECRET', secret);
    try {
      const payload = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { order_id: 'order_' + randomUUID() } } },
      });
      const signature = createHmac('sha256', secret).update(payload).digest('hex');
      const send = (data: string, sig: string) =>
        http()
          .post('/api/v1/webhooks/razorpay')
          .set('Content-Type', 'application/json')
          .set('x-razorpay-signature', sig)
          .send(data);
      await send(payload, '').expect(403);
      await send(payload + ' ', signature).expect(403);
      await send(payload, signature).expect(200);
    } finally {
      config.set('RAZORPAY_WEBHOOK_SECRET', old);
      if (!old) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    }
  });
  it('exposes independent health probes and documented routes', async () => {
    await http()
      .get('/api/v1/health')
      .expect(200, { success: true, data: { status: 'ok' } });
    const ready = await http().get('/api/v1/health/ready').expect(200);
    expect(ready.body.data.checks).toEqual({ postgres: 'up', redis: 'up' });
    const docs = await http().get('/api/docs-json').expect(200);
    expect(docs.body.paths[auth + 'login'].post).toBeDefined();
  });

  it('rejects missing tokens, untrusted origins and user-supplied roles', async () => {
    const res = await http()
      .post(auth + 'register')
      .send(account)
      .expect(403);
    expect(res.body).toMatchObject({
      success: false,
      errorCode: 'INVALID_CSRF',
      requestId: res.headers['x-request-id'],
    });
    await post('register').set('Origin', 'https://untrusted.example').send(account).expect(403);
    await post('register')
      .send({ ...account, role: 'ADMIN' })
      .expect(400);
    await http().get('/api/v1/users').expect(401);
  });

  it('registers, authorizes current roles, rotates once under contention and revokes both tokens', async () => {
    const signup = await post('register')
      .send({ ...account, email: account.email.toUpperCase() })
      .expect(201);
    const { user } = signup.body.data;
    expect(user).toEqual({
      id: expect.any(String),
      email: account.email,
      firstName: account.firstName,
      lastName: account.lastName,
      role: 'CUSTOMER',
    });
    const initial = cookies(signup);
    const names = { firstName: 'Demo', lastName: 'Name' };
    await post('profile').send(names).expect(401);
    await post('profile', initial)
      .send({ ...names, role: 'ADMIN' })
      .expect(400);
    await post('profile', initial)
      .send({ ...names, email: 'demo@example.test' })
      .expect(400);
    expect(initial).toContain('access_token=');
    expect(initial).toContain('refresh_token=');
    await post('register').send(account).expect(409);
    await http()
      .get(auth + 'me')
      .set('Cookie', initial)
      .expect(200, { success: true, data: { user } });
    await http().get('/api/v1/users').set('Cookie', initial).expect(403);
    await db.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
    const list = await http().get('/api/v1/users?limit=1').set('Cookie', initial).expect(200);
    expect(list.body.data.users).toHaveLength(1);
    expect(list.text).not.toContain('passwordHash');
    await db.user.update({ where: { id: user.id }, data: { role: 'CUSTOMER' } });
    await http().get('/api/v1/users').set('Cookie', initial).expect(403);
    const attempts = await Promise.all([post('refresh', initial), post('refresh', initial)]);
    expect(attempts.map((r) => r.status).sort()).toEqual([200, 401]);
    const renewed = cookies(attempts.find((r) => r.status === 200)!);
    await post('logout', renewed).expect(200);
    await http()
      .get(auth + 'me')
      .set('Cookie', renewed)
      .expect(401);
    await post('refresh', renewed).expect(401);
    await post('login').send({ email: account.email, password: randomUUID() }).expect(401);
    const signedIn = await post('login')
      .send({ email: account.email, password: account.password })
      .expect(200);
    expect(signedIn.body.data.user).toEqual(user);
    expect(signedIn.headers['x-ratelimit-limit']).toBe('10');
    const write = (path: string) =>
      http()
        .post('/api/v1/' + path)
        .set('Cookie', csrf + '; ' + cookies(signedIn))
        .set('X-CSRF-Token', token);
    const trip = {
      mode: 'flight',
      origin: 'BLR',
      destination: 'DEL',
      departure: '2099-01-01',
      returning: null,
      adults: 1,
      children: 0,
      infants: 0,
      cabin: 'Economy',
    };
    await write('flights/search')
      .send({ ...trip, destination: 'BLR' })
      .expect(400);
    const {
      body: { data },
    } = await write('flights/search').send(trip).expect(201);
    const input = {
      searchId: data.searchId,
      choices: [1],
      passengers: [{ name: 'Test User', dob: '1995-01-01' }],
    };
    await write('bookings')
      .send({ ...input, total: 1 })
      .expect(400);
    await write('bookings')
      .send({ ...input, searchId: randomUUID() })
      .expect(409);
    await write('bookings')
      .send({ ...input, choices: [9] })
      .expect(400);
    const confirmed = await write('bookings').send(input).expect(201);
    expect(confirmed.body.data.total).toBe(data.legs[0][1].total);
    const retry = await write('bookings').send(input).expect(201);
    expect(retry.body.data.reference).toBe(confirmed.body.data.reference);
    const path = 'bookings/' + confirmed.body.data.reference + '/';
    const doc = (kind: string) =>
      http()
        .get('/api/v1/' + path + 'documents/' + kind)
        .set('Cookie', cookies(signedIn));
    await doc('ticket').expect(404);
    const mock = jest.spyOn(globalThis, 'fetch');
    const old = process.env;
    process.env = {
      ...old,
      RAZORPAY_KEY_ID: 'rzp_test_demo',
      RAZORPAY_KEY_SECRET: 'fake',
      SMTP_URL: '',
    };
    try {
      mock.mockResolvedValueOnce(Response.json({ id: 'order_test' }));
      const order = await write(path + 'order')
        .send({})
        .expect(201);
      const amount = confirmed.body.data.total * 100;
      expect(order.body.data.amount).toBe(amount);
      const callback = {
        razorpay_payment_id: 'pay_test',
        razorpay_order_id: 'order_test',
        razorpay_signature: 'bad',
      };
      await write(path + 'verify')
        .send(callback)
        .expect(400);
      callback.razorpay_signature = createHmac('sha256', 'fake')
        .update('order_test|pay_test')
        .digest('hex');
      const payment = {
        id: 'pay_test',
        order_id: 'order_test',
        currency: 'INR',
        status: 'captured',
        amount,
      };
      mock.mockResolvedValueOnce(Response.json({ items: [{ ...payment, amount: 1 }] }));
      expect((await write(path + 'verify').send(callback)).body.data.status).toBe('PENDING');
      mock.mockResolvedValueOnce(Response.json({ items: [payment] }));
      expect((await write(path + 'verify').send(callback)).body.data.status).toBe('PAID');
      await doc('ticket').expect(200).expect('content-type', /pdf/);
      await doc('invoice').expect(200).expect('content-type', /pdf/);
      await doc('email').expect(200);
      mock.mockResolvedValueOnce(Response.json({ id: 'rfnd_test' })).mockResolvedValueOnce(
        Response.json({
          items: [{ id: 'rfnd_test', payment_id: 'pay_test', status: 'processed', amount }],
        }),
      );
      const cancelled = await write(path + 'cancel')
        .send({})
        .expect(201);
      expect(cancelled.body.data.status).toBe('REFUNDED');
      expect(cancelled.body.data.refundAmount).toBe(amount / 100);
      await write(path + 'cancel')
        .send({})
        .expect(201);
      expect(mock).toHaveBeenCalledTimes(5);
      await doc('ticket').expect(404);
    } finally {
      mock.mockRestore();
      process.env = old;
    }
    await http().get('/api/v1/bookings').expect(401);
  });
  it('limits operators to their own fleet and serializes competing reservations and maintenance', async () => {
    const register = async () =>
      post('register')
        .send({ ...account, email: randomUUID() + '@example.com' })
        .expect(201);
    const op = await register(),
      customer = await register();
    const owner = op.body.data.user.id;
    const write = (session: Response, path: string, body: object = {}) =>
      http()
        .post('/api/v1/' + path)
        .set('Cookie', csrf + '; ' + cookies(session))
        .set('X-CSRF-Token', token)
        .send(body);
    try {
      await db.user.update({ where: { id: owner }, data: { role: 'OPERATOR' } });
      await http().get('/api/v1/operator').set('Cookie', cookies(customer)).expect(403);
      const plane = await write(op, 'operator/aircraft', {
        model: 'Demo',
        category: 'Light',
        seats: 6,
        rate: 120000,
        base: 'BLR',
        range: 3000,
        operator: 'Example',
        amenities: 'Snacks',
      }).expect(201);
      const planeId = plane.body.data.id;
      const period = { start: '2099-05-01T10:00:00.000Z', end: '2099-05-01T13:00:00.000Z' };
      const block = () => write(op, 'operator/aircraft/' + planeId + '/blocks', period);
      const blocked = await block().expect(201);
      const request = () =>
        write(customer, 'charter/requests', {
          ...period,
          origin: 'BLR',
          destination: 'GOI',
          returning: false,
          guests: 3,
          notes: '',
          instant: false,
          preferred: planeId,
        });
      await request().expect(409);
      await write(op, 'operator/blocks/' + blocked.body.data.id + '/remove').expect(201);
      const quote = async () => {
        const r = await request().expect(201);
        const result = await write(op, 'operator/quotes', {
          requestId: r.body.data.id,
          planeId,
          price: 400000,
          terms: 'Includes catering',
        }).expect(201);
        return result.body.data.id;
      };
      const ids = [await quote(), await quote()];
      await write(op, 'charter/quotes/' + ids[0] + '/reserve').expect(404);
      const attempts = await Promise.all(
        ids.map((id) => write(customer, 'charter/quotes/' + id + '/reserve')),
      );
      expect(attempts.map((x) => x.status).sort()).toEqual([201, 409]);
      const winner = attempts.find((x) => x.status === 201)!.body.data;
      expect(
        (await db.booking.findUniqueOrThrow({ where: { reference: winner.depositRef } })).total,
      ).toBe(100000);
      await write(customer, 'charter/quotes/' + winner.id + '/balance').expect(409);
      await write(op, 'operator/aircraft/' + planeId + '/remove').expect(409);
      await write(customer, 'operator/aircraft/' + planeId + '/remove').expect(403);
      await block().expect(409);
      await write(customer, 'bookings/' + winner.depositRef + '/cancel').expect(201);
      await block().expect(201);
      await write(op, 'operator/aircraft/' + planeId + '/remove').expect(201);
      expect((await db.aircraft.findUniqueOrThrow({ where: { id: planeId } })).active).toBe(false);
      const dashboard = await http().get('/api/v1/operator').set('Cookie', cookies(op)).expect(200);
      expect(dashboard.body.data.fleet.some((p: { id: string }) => p.id === planeId)).toBe(false);
    } finally {
      await db.user.delete({ where: { id: customer.body.data.user.id } });
      await db.grounding.deleteMany({ where: { plane: { owner } } });
      await db.aircraft.deleteMany({ where: { owner } });
      await db.user.delete({ where: { id: owner } });
    }
  });
  it('protects admin actions, verifies applicants, revokes sessions and reconciles collections', async () => {
    const signup = () =>
      post('register')
        .send({ ...account, email: randomUUID() + '@example.com' })
        .expect(201);
    const admin = await signup(),
      customer = await signup();
    const actor = admin.body.data.user.id,
      id = customer.body.data.user.id;
    const write = (session: Response, path: string, body: object = {}) =>
      http()
        .post('/api/v1/' + path)
        .set('Cookie', csrf + '; ' + cookies(session))
        .set('X-CSRF-Token', token)
        .send(body);
    const get = (path: string) =>
      http()
        .get('/api/v1/admin/' + path)
        .set('Cookie', cookies(admin))
        .expect(200);
    const reason = 'Integration review';
    const update = (action: string) => write(admin, 'admin/users/' + id, { action, reason });
    try {
      await db.user.update({ where: { id: actor }, data: { role: 'ADMIN' } });
      await http().get('/api/v1/admin/users').expect(401);
      await http().get('/api/v1/admin/system').set('Cookie', cookies(customer)).expect(403);
      await http().get('/internal/metrics').expect(404);
      const system = await get('system');
      expect(system.body.data.checks).toEqual({ postgres: 'up', redis: 'up' });
      expect(system.body.data.total).toBeGreaterThan(0);
      await http().get('/api/v1/admin/users').set('Cookie', cookies(customer)).expect(403);
      await write(admin, 'admin/users/' + actor, { action: 'suspend', reason }).expect(409);
      await update('approve').expect(409);
      const apply = () =>
        write(customer, 'operator-application', { company: 'Test Air', certificate: 'TEST-123' });
      await apply().expect(201);
      await apply().expect(409);
      await update('reject').expect(201);
      await apply().expect(201);
      const queue = await get('users?status=PENDING&q=' + customer.body.data.user.email);
      expect(queue.body.data.rows[0]).toMatchObject({ id, certificate: 'TEST-123' });
      expect(queue.body.data.rows[0]).not.toHaveProperty('passwordHash');
      const reference = 'AV-' + randomUUID();
      const manage = 'bookings/' + reference + '/admin/';
      await write(customer, manage + 'cancel', { reason }).expect(403);
      const totals = async () =>
        (
          (await get('analytics?days=7')).body.data.series as { gross: number; refund: number }[]
        ).reduce((n, p) => n + p.gross - p.refund, 0);
      const initial = await totals();
      await db.booking.create({
        data: {
          reference,
          userId: id,
          status: 'PAID',
          total: 1500,
          searchId: randomUUID(),
          gatewayOrder: 'demo_' + reference,
          paymentId: 'demo_pay_' + reference,
          paidAt: new Date(),
          passengers: [],
          itinerary: {
            trip: { cabin: 'Economy' },
            flights: [{ date: '2099-02-10', start: 60, total: 1500, refundable: true }],
          },
        },
      });
      expect(await totals()).toBe(initial + 1500);
      expect(
        (await write(admin, manage + 'sync', { reason }).expect(201)).body.data.detail,
      ).toContain('Simulator');
      await write(admin, manage + 'cancel', { reason }).expect(201);
      expect(await totals()).toBe(initial);
      await update('suspend').expect(201);
      await http().get('/api/v1/operator-application').set('Cookie', cookies(customer)).expect(401);
      await post('refresh', cookies(customer)).expect(401);
      await post('login')
        .send({ email: customer.body.data.user.email, password: account.password })
        .expect(401);
      await update('restore').expect(201);
      await update('approve').expect(201);
      await update('reject').expect(409);
      expect((await db.user.findUniqueOrThrow({ where: { id } })).role).toBe('OPERATOR');
      expect((await get('events?q=' + actor)).body.data.total).toBeGreaterThanOrEqual(8);
    } finally {
      await db.adminEvent.deleteMany({ where: { actor } });
      await db.user.deleteMany({ where: { id: { in: [actor, id] } } });
    }
  });
  it('reprices Duffel bundles, places one order on concurrent captures and recovers unknown outcomes', async () => {
    const session = await post('login')
      .send({ email: account.email, password: account.password })
      .expect(200);
    const write = (path: string, body: object = {}) =>
      http()
        .post('/api/v1/' + path)
        .set('Cookie', csrf + '; ' + cookies(session))
        .set('X-CSRF-Token', token)
        .send(body);
    const env = process.env;
    process.env = {
      ...env,
      FLIGHT_MODE: 'test',
      DUFFEL_TOKEN: 'duffel_test_' + randomUUID(),
      SMTP_URL: '',
    };
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    const carrier = { name: 'Test Airways', iata_code: 'ZZ' };
    const trip = {
      mode: 'flight',
      origin: 'BLR',
      destination: 'DEL',
      departure: '2099-02-01',
      returning: '2099-02-05',
      adults: 1,
      children: 0,
      infants: 0,
      cabin: 'Economy',
    };
    const slice = (from: string, to: string, date: string) => ({
      duration: 'PT2H30M',
      segments: [
        {
          origin: { iata_code: from },
          destination: { iata_code: to },
          departing_at: date + 'T09:00:00',
          arriving_at: date + 'T11:30:00',
          operating_carrier: carrier,
          marketing_carrier: carrier,
          marketing_carrier_flight_number: '101',
        },
      ],
    });
    const offer = {
      id: 'off_fixture',
      live_mode: false,
      expires_at: new Date(Date.now() + 300000).toISOString(),
      total_amount: '12345.00',
      total_currency: 'INR',
      passenger_identity_documents_required: false,
      passengers: [{ id: 'pas_fixture' }],
      slices: [slice('BLR', 'DEL', trip.departure), slice('DEL', 'BLR', trip.returning)],
    };
    let changed = false,
      ambiguous = false,
      attempts = 0;
    const supplier = (reference: string) => ({
      id: 'ord_' + reference,
      metadata: { aerovia: reference },
      booking_reference: 'DEMO12',
      live_mode: offer.live_mode,
      payment_status: { awaiting_payment: false },
      documents: [{ type: 'electronic_ticket', unique_identifier: '1234567890123' }],
    });
    let reference = '';
    const remote = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = new URL(String(url));
      if (path.hostname === 'api.razorpay.com') {
        if (path.pathname === '/v1/orders') {
          expect(JSON.parse(String(init?.body))).toMatchObject({
            amount: 1234500,
            currency: 'INR',
          });
          return Response.json({ id: 'order_livefixture' });
        }
        if (path.pathname === '/v1/orders/order_livefixture/payments')
          return Response.json({
            items: [
              {
                id: 'pay_livefixture',
                order_id: 'order_livefixture',
                amount: 1234500,
                status: 'captured',
                currency: 'INR',
              },
            ],
          });
        throw Error('Unexpected gateway request');
      }
      expect(path.hostname).toEqual('api.duffel.com');
      if (path.pathname === '/air/offer_requests')
        return Response.json({
          data: { offers: [{ ...offer, passenger_identity_documents_required: true }, offer] },
        });
      if (path.pathname === '/air/offers/off_fixture')
        return Response.json({ data: changed ? { ...offer, total_amount: '12346.00' } : offer });
      if (path.pathname === '/air/orders' && init?.method === 'POST') {
        attempts++;
        const payload = JSON.parse(String(init.body)).data;
        expect(payload.payments[0]).toEqual({
          amount: '12345.00',
          currency: 'INR',
          type: 'balance',
        });
        expect(payload.passengers[0].id).toBe('pas_fixture');
        reference = payload.metadata.aerovia;
        if (ambiguous) throw Error('lost response');
        return Response.json({ data: supplier(reference) });
      }
      if (path.pathname === '/air/orders' && path.searchParams.get('offer_id') === offer.id)
        return Response.json({ data: [supplier(reference)] });
      throw Error('Unexpected request');
    });
    const book = async () => {
      const search = (await write('flights/search', trip).expect(201)).body.data;
      expect(search.legs[0]).toHaveLength(1);
      expect(search.legs[0][0].inbound.from).toBe('DEL');
      expect(JSON.stringify(search)).not.toContain('off_fixture');
      const input = {
        searchId: search.searchId,
        choices: [0],
        passengers: [
          { name: 'Mira', family: 'Shah', title: 'ms', phone: '+919999999999', dob: '1999-01-01' },
        ],
      };
      changed = true;
      await write('bookings', input).expect(409);
      changed = false;
      const b = (await write('bookings', input).expect(201)).body.data;
      expect(b.total).toBe(12345);
      const path = 'bookings/' + b.reference + '/';
      changed = true;
      await write(path + 'order').expect(409);
      changed = false;
      await write(path + 'order').expect(201);
      return path;
    };
    try {
      const path = await book();
      const pay = (route: string) => write(route + 'verify', { result: 'success' }).expect(201);
      await Promise.all([pay(path), pay(path)]);
      expect(attempts).toBe(1);
      const paid = (await write(path + 'sync').expect(201)).body.data;
      expect(paid).toMatchObject({ status: 'PAID', pnr: 'DEMO12', tickets: ['1234567890123'] });
      await http()
        .get('/api/v1/' + path + 'documents/ticket')
        .set('Cookie', cookies(session))
        .expect(200);
      await write(path + 'cancel').expect(409);
      const abandoned = await book();
      changed = true;
      expect((await pay(abandoned)).body.data.status).toBe('REFUNDED');
      expect(attempts).toBe(1);
      changed = false;
      ambiguous = true;
      const interrupted = await book();
      expect((await pay(interrupted)).body.data.status).toBe('REVIEW');
      await http()
        .get('/api/v1/' + interrupted + 'documents/ticket')
        .set('Cookie', cookies(session))
        .expect(404);
      expect((await write(interrupted + 'sync').expect(201)).body.data.status).toBe('PAID');
      expect(attempts).toBe(2);
      // Exercise the production switches with entirely synthetic credentials.
      // The fetch mock above rejects every unexpected endpoint.
      const gatewaySecret = randomUUID(),
        webhookSecret = randomUUID();
      const config = app.get(ConfigService),
        oldSecret = config.get('RAZORPAY_WEBHOOK_SECRET');
      config.set('RAZORPAY_WEBHOOK_SECRET', webhookSecret);
      try {
        Object.assign(process.env, {
          NODE_ENV: 'production',
          FLIGHT_MODE: 'live',
          ENABLE_LIVE_BOOKINGS: 'yes',
          DUFFEL_TOKEN: 'duffel_live_' + randomUUID(),
          RAZORPAY_KEY_ID: 'rzp_live_fixture',
          RAZORPAY_KEY_SECRET: gatewaySecret,
        });
        offer.live_mode = true;
        ambiguous = false;
        const live = await book();
        await write(live + 'verify', { result: 'success' }).expect(400);
        const event = JSON.stringify({
          event: 'order.paid',
          payload: { order: { entity: { id: 'order_livefixture' } } },
        });
        const notify = () =>
          http()
            .post('/api/v1/webhooks/razorpay')
            .set('Content-Type', 'application/json')
            .set(
              'x-razorpay-signature',
              createHmac('sha256', webhookSecret).update(event).digest('hex'),
            )
            .send(event)
            .expect(200);
        await Promise.all([notify(), notify()]);
        const ref = live.split('/')[1]!;
        for (let i = 0; i < 40; i++) {
          const state = await db.booking.findUniqueOrThrow({ where: { reference: ref } });
          if (state.status === 'PAID' && state.mailStatus === 'PREVIEW') break;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        expect(await db.booking.findUnique({ where: { reference: ref } })).toMatchObject({
          status: 'PAID',
          inventory: 'live',
          pnr: 'DEMO12',
          mailStatus: 'PREVIEW',
        });
        expect(attempts).toBe(3);
      } finally {
        config.set('RAZORPAY_WEBHOOK_SECRET', oldSecret);
      }
    } finally {
      remote.mockRestore();
      process.env = env;
    }
  });
});
