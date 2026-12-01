/**
 * A device signed out under Devices must lose access everywhere:
 *  - requireAuth's refresh-cookie fallback must not mint a new access token for it;
 *  - the socket handshake must refuse it, and revoking it must drop its live sockets.
 */
process.env.ACCESS_TOKEN_SECRET = 'test-access-secret';
process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret';

const jwt = require('jsonwebtoken');

jest.mock('../../identity', () => ({ users: { findByRefreshTokenHash: jest.fn() } }));
jest.mock('../../features/devices/devices.service', () => {
  const actual = jest.requireActual('../../features/devices/devices.service');
  return { ...actual, isRequestDeviceRevoked: jest.fn() };
});

const identity = require('../../identity');
const devices = require('../../features/devices/devices.service');
const requireAuth = require('../middleware/auth');
const registerSocketAuth = require('../../socket/socketAuth');

const DEVICE = 'web-device-0001';

function mockRes() {
  const res = { headers: {} };
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.setHeader = jest.fn((k, v) => { res.headers[k] = v; });
  return res;
}

describe('requireAuth refresh-cookie fallback', () => {
  const refresh = jwt.sign({ sub: 'u1' }, process.env.REFRESH_TOKEN_SECRET, { expiresIn: '1d' });

  beforeEach(() => {
    identity.users.findByRefreshTokenHash.mockResolvedValue({
      _id: 'u1', roles: ['user'], companyRole: 'admin',
      refreshToken: { expiresAt: new Date(Date.now() + 86400000) },
    });
  });

  test('refuses a revoked device', async () => {
    devices.isRequestDeviceRevoked.mockResolvedValue(true);
    const req = { headers: { 'x-device-id': DEVICE }, cookies: { jwt: refresh } };
    const res = mockRes();
    const next = jest.fn();
    await requireAuth(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0][0].code).toBe('DEVICE_REVOKED');
    expect(res.setHeader).not.toHaveBeenCalled();
  });

  test('mints a token with the same claims as sign-in for a live device', async () => {
    devices.isRequestDeviceRevoked.mockResolvedValue(false);
    const req = { headers: {}, cookies: { jwt: refresh } };
    const res = mockRes();
    const next = jest.fn();
    await requireAuth(req, res, next);
    expect(next).toHaveBeenCalled();
    const minted = jwt.verify(res.headers['x-access-token'], process.env.ACCESS_TOKEN_SECRET);
    expect(minted).toMatchObject({ sub: 'u1', roles: ['user'], companyRole: 'admin' });
  });
});

describe('socket handshake', () => {
  let middleware;
  beforeAll(() => {
    registerSocketAuth({ use: (fn) => { middleware = fn; } });
  });

  const token = () => jwt.sign({ sub: 'u1' }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '5m' });
  const socketWith = (handshake) => ({ handshake, join: jest.fn() });

  test('refuses a revoked device', async () => {
    devices.isRequestDeviceRevoked.mockResolvedValue(true);
    const socket = socketWith({ auth: { token: token(), deviceId: DEVICE }, headers: {} });
    const next = jest.fn();
    await middleware(socket, next);
    expect(next.mock.calls[0][0]?.data?.code).toBe('DEVICE_REVOKED');
    expect(socket.join).not.toHaveBeenCalled();
  });

  test('joins the device room (id from auth or from the device cookie)', async () => {
    devices.isRequestDeviceRevoked.mockResolvedValue(false);
    const viaAuth = socketWith({ auth: { token: token(), deviceId: DEVICE }, headers: {} });
    const viaCookie = socketWith({ auth: { token: token() }, headers: { cookie: `a=b; ${devices.DEVICE_COOKIE}=${DEVICE}` } });
    for (const socket of [viaAuth, viaCookie]) {
      const next = jest.fn();
      await middleware(socket, next);
      expect(next).toHaveBeenCalledWith();
      expect(socket.join).toHaveBeenCalledWith(registerSocketAuth.deviceRoom('u1', DEVICE));
      expect(socket.user).toEqual({ id: 'u1', deviceId: DEVICE });
    }
  });

  test('lets the token through when the device check cannot reach the database', async () => {
    devices.isRequestDeviceRevoked.mockRejectedValue(new Error('db down'));
    const socket = socketWith({ auth: { token: token(), deviceId: DEVICE }, headers: {} });
    const next = jest.fn();
    await middleware(socket, next);
    expect(next).toHaveBeenCalledWith();
  });

  test('no device id: connects without a device room', async () => {
    const socket = socketWith({ auth: { token: token() }, headers: {} });
    const next = jest.fn();
    await middleware(socket, next);
    expect(next).toHaveBeenCalledWith();
    expect(socket.join).not.toHaveBeenCalled();
  });
});

describe('disconnectDevice', () => {
  test('drops every socket in the device room', () => {
    const disconnectSockets = jest.fn();
    const io = { in: jest.fn(() => ({ disconnectSockets })) };
    require('../../socket/getIO').setIO(io);
    registerSocketAuth.disconnectDevice('u1', DEVICE);
    expect(io.in).toHaveBeenCalledWith(registerSocketAuth.deviceRoom('u1', DEVICE));
    expect(disconnectSockets).toHaveBeenCalledWith(true);
    require('../../socket/getIO').setIO(null);
  });
});
