import { S3, SQS } from "aws-sdk";
import csv from "csv-parser";

const s3 = new S3();
const sqs = new SQS();
const queueUrl = process.env.CATALOG_ITEMS_QUEUE_URL;

export const handler = async (event: any) => {
  try {
    if (!queueUrl) {
      throw new Error("CATALOG_ITEMS_QUEUE_URL is not configured");
    }

    console.log("S3 event:", JSON.stringify(event));

    for (const record of event.Records) {
      const bucket = record.s3.bucket.name;
      const key = decodeURIComponent(
        record.s3.object.key.replace(/\+/g, " ")
      );

      console.log(`Processing file: ${key} from bucket: ${bucket}`);

      const stream = s3
        .getObject({
          Bucket: bucket,
          Key: key,
        })
        .createReadStream();

      await new Promise<void>((resolve, reject) => {
        const sendMessagePromises: Promise<unknown>[] = [];

        stream
          .pipe(csv())
          .on("data", (data: any) => {
            sendMessagePromises.push(
              sqs
                .sendMessage({
                  QueueUrl: queueUrl,
                  MessageBody: JSON.stringify(data),
                })
                .promise()
            );
          })
          .on("error", (error: any) => {
            console.error("Error parsing CSV:", error);
            reject(error);
          })
          .on("end", async () => {
            await Promise.all(sendMessagePromises);
            console.log(`Finished parsing file: ${key}`);
            resolve();
          });
      });
    }

    return { statusCode: 200, body: "OK" };
  } catch (error) {
    console.log("Error:", error);
    return { statusCode: 500, body: "Error processing file" };
  }
};
