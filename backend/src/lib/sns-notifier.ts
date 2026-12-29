import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";

export interface SnsPublishPort {
  publishMessage(subject: string, message: string): Promise<void>;
}

export class AwsSnsTopicPublisher implements SnsPublishPort {
  constructor(
    private readonly topicArn: string = process.env.SNS_TOPIC_ARN ?? "",
    private readonly sns: Pick<SNSClient, "send"> = new SNSClient({})
  ) {}

  async publishMessage(subject: string, message: string): Promise<void> {
    if (!this.topicArn) return;
    await this.sns.send(
      new PublishCommand({
        TopicArn: this.topicArn,
        Subject: subject.slice(0, 100),
        Message: message,
      })
    );
  }
}
