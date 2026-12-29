import { TOPIC_ROBOT, type DWClient } from 'dingtalk-stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

const clients: DWClient[] = [];
vi.mock('dingtalk-stream', async (importOriginal) => {
  const actual = await importOriginal<typeof import('dingtalk-stream')>();
  class FakeClient extends actual.DWClient {
    override async connect() { clients.push(this); this.connected = true; }
    override disconnect() { this.connected = false; }
  }
  return { ...actual, DWClient: FakeClient };
});

import { DingTalkRobotStreamService } from './dingtalk-robot-stream.service';

describe('DingTalkRobotStreamService', () => {
  afterEach(() => { clients.length = 0; });

  function create(env: Record<string, string>) {
    const robot = { handle: vi.fn(async () => new Promise<void>(() => undefined)) };
    const service = new DingTalkRobotStreamService({ get: (key: string) => env[key] } as never, robot as never);
    return { service, robot };
  }

  it('默认不连接，缺少凭据时也不连接', () => {
    create({ DINGTALK_APP_ID: 'id', DINGTALK_APP_SECRET: 'secret' }).service.onApplicationBootstrap();
    create({ DINGTALK_ROBOT_ENABLED: 'true' }).service.onApplicationBootstrap();
    expect(clients).toHaveLength(0);
  });

  it('只订阅机器人消息并在处理完成前确认接收', () => {
    const { service, robot } = create({ DINGTALK_ROBOT_ENABLED: 'true', DINGTALK_APP_ID: 'id', DINGTALK_APP_SECRET: 'secret' });
    service.onApplicationBootstrap();
    const [client] = clients;
    expect(client.config.subscriptions).toEqual([{ type: 'CALLBACK', topic: TOPIC_ROBOT }]);
    const ack = vi.spyOn(client, 'socketCallBackResponse').mockImplementation(() => undefined);
    client.onCallback({ headers: { topic: TOPIC_ROBOT, messageId: 'stream-1' }, data: '{}' } as never);
    expect(ack).toHaveBeenCalledWith('stream-1', { status: 'SUCCESS' });
    expect(robot.handle).toHaveBeenCalledWith('{}');
    service.onApplicationShutdown();
    expect(client.connected).toBe(false);
  });
});
