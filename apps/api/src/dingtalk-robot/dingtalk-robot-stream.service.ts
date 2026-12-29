import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DWClient, TOPIC_ROBOT, type DWClientDownStream } from 'dingtalk-stream';
import { DingTalkRobotService } from './dingtalk-robot.service';

@Injectable()
export class DingTalkRobotStreamService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DingTalkRobotStreamService.name);
  private client: DWClient | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly robot: DingTalkRobotService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get<string>('DINGTALK_ROBOT_ENABLED')?.trim().toLowerCase() !== 'true') return;
    const clientId = this.config.get<string>('DINGTALK_APP_ID')?.trim();
    const clientSecret = this.config.get<string>('DINGTALK_APP_SECRET')?.trim();
    if (!clientId || !clientSecret) {
      this.logger.warn('钉钉机器人未启动：缺少 DINGTALK_APP_ID 或 DINGTALK_APP_SECRET。');
      return;
    }

    const client = new DWClient({ clientId, clientSecret, keepAlive: true, debug: false });
    // SDK 默认订阅全部事件，这里只保留机器人消息。
    client.config.subscriptions = [];
    client.registerCallbackListener(TOPIC_ROBOT, (message) => this.onMessage(client, message));
    this.client = client;
    void client.connect()
      .then(() => {
        if (this.client !== client) client.disconnect();
        else if (client.connected) this.logger.log('钉钉机器人 Stream 已连接。');
        else this.logger.warn('钉钉机器人 Stream 首次连接失败，将自动重试。');
      })
      .catch(() => this.logger.warn('钉钉机器人 Stream 连接异常。'));
  }

  onApplicationShutdown() {
    const client = this.client;
    this.client = null;
    client?.disconnect();
  }

  private onMessage(client: DWClient, message: DWClientDownStream) {
    try {
      // 先确认接收，避免 AI 处理期间钉钉重复推送。
      client.socketCallBackResponse(message.headers.messageId, { status: 'SUCCESS' });
    } catch {
      this.logger.warn('钉钉机器人消息确认失败。');
    }
    void this.robot.handle(message.data).catch(() => this.logger.warn('钉钉机器人消息处理异常。'));
  }
}
