import { DynamoDB, SNS } from "aws-sdk";
import { SQSEvent } from "aws-lambda";
import { randomUUID } from "crypto";

const dynamoDB = new DynamoDB.DocumentClient();
const sns = new SNS();

const productsTable = process.env.PRODUCTS_TABLE;
const stockTable = process.env.STOCK_TABLE;
const createProductTopicArn = process.env.CREATE_PRODUCT_TOPIC_ARN;

interface IncomingProduct {
  title: string;
  description?: string;
  price: number | string;
  count?: number | string;
}

export const handler = async (event: SQSEvent) => {
  if (!productsTable || !stockTable) {
    throw new Error("PRODUCTS_TABLE and STOCK_TABLE must be configured");
  }

  const createdProducts: Array<{
    id: string;
    title: string;
    price: number;
    count: number;
  }> = [];

  for (const record of event.Records) {
    const parsedBody = JSON.parse(record.body) as IncomingProduct;

    if (!parsedBody.title || parsedBody.price === undefined) {
      console.warn("Skipping invalid record", record.body);
      continue;
    }

    const id = randomUUID();
    const price = Number(parsedBody.price);
    const count = Number(parsedBody.count ?? 0);

    await dynamoDB
      .put({
        TableName: productsTable,
        Item: {
          id,
          title: parsedBody.title,
          description: parsedBody.description ?? "",
          price,
        },
      })
      .promise();

    await dynamoDB
      .put({
        TableName: stockTable,
        Item: {
          product_id: id,
          count,
        },
      })
      .promise();

    createdProducts.push({ id, title: parsedBody.title, price, count });
  }

  if (createProductTopicArn && createdProducts.length > 0) {
    await sns
      .publish({
        TopicArn: createProductTopicArn,
        Subject: "Products created from SQS batch",
        Message: JSON.stringify(
          {
            createdCount: createdProducts.length,
            products: createdProducts,
          },
          null,
          2
        ),
      })
      .promise();
  }

  return {
    statusCode: 200,
    body: JSON.stringify({
      processed: event.Records.length,
      created: createdProducts.length,
    }),
  };
};
