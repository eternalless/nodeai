import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createYoga } from 'graphql-yoga';
import { makeExecutableSchema } from '@graphql-tools/schema';
import OpenAI from 'openai';

// 类型定义
interface Env {
  OPENAI_API_KEY: string;
  ENVIRONMENT?: string;
}

interface Context {
  openai: OpenAI;
  env: Env;
}

// GraphQL Schema 定义
const typeDefs = /* GraphQL */ `
  type Query {
    healthCheck: String!
    generateText(prompt: String!): String!
    createEmbedding(text: String!): [Float!]!
  }

  type Mutation {
    createChatCompletion(input: ChatCompletionInput!): ChatCompletionResponse!
  }

  input ChatCompletionInput {
    message: String!
    model: String = "gpt-3.5-turbo"
    temperature: Float = 0.7
    maxTokens: Int = 1000
    systemMessages: [String!]
  }

  type ChatCompletionResponse {
    id: String!
    object: String!
    created: Int!
    model: String!
    choices: [ChatMessage!]!
    usage: Usage!
  }

  type ChatMessage {
    role: String!
    content: String!
  }

  type Usage {
    promptTokens: Int!
    completionTokens: Int!
    totalTokens: Int!
  }
`;

// Resolvers
const resolvers = {
  Query: {
    healthCheck: () => 'OpenAI GraphQL API is running on Cloudflare Workers!',
    
    generateText: async (_: any, { prompt}: any, context: Context) => {
      try {
        const completion = await context.openai.chat.completions.create({
          model: 'deepseek-chat',
          messages: [{ role: 'user', content: prompt }],
        });

        return completion.choices[0]?.message?.content || '';
      } catch (error) {
        throw new Error(`OpenAI API error: ${error.message}`);
      }
    },

    createEmbedding: async (_: any, { text }: any, context: Context) => {
      try {
        const embedding = await context.openai.embeddings.create({
          model: 'text-embedding-ada-002',
          input: text,
        });

        return embedding.data[0].embedding;
      } catch (error) {
        throw new Error(`OpenAI API error: ${error.message}`);
      }
    },
  },

  Mutation: {
    createChatCompletion: async (_: any, { input }: any, context: Context) => {
      try {
        const messages: any[] = [];

        // 添加系统消息
        if (input.systemMessages && input.systemMessages.length > 0) {
          input.systemMessages.forEach((systemMsg: string) => {
            messages.push({
              role: 'system',
              content: systemMsg,
            });
          });
        }

        // 添加用户消息
        messages.push({
          role: 'user',
          content: input.message,
        });

        const completion = await context.openai.chat.completions.create({
          model: input.model || 'gpt-3.5-turbo',
          messages,
          temperature: input.temperature || 0.7,
          max_tokens: input.maxTokens || 1000,
        });

        return {
          id: completion.id,
          object: completion.object,
          created: completion.created,
          model: completion.model,
          choices: completion.choices.map(choice => ({
            role: choice.message.role,
            content: choice.message.content || '',
          })),
          usage: {
            promptTokens: completion.usage?.prompt_tokens || 0,
            completionTokens: completion.usage?.completion_tokens || 0,
            totalTokens: completion.usage?.total_tokens || 0,
          },
        };
      } catch (error) {
        throw new Error(`OpenAI API error: ${error.message}`);
      }
    },
  },
};

// 创建 Schema
const schema = makeExecutableSchema({
  typeDefs,
  resolvers,
});

// 创建 Hono 应用
const app = new Hono<{ Bindings: Env }>();

// 中间件
app.use('*', cors());

// 健康检查端点
app.get('/', (c) => {
  return c.text('OpenAI GraphQL Worker is running!');
});

// GraphQL 端点
app.use('/graphql', async (c) => {
  const env = c.env;
  
  if (!env.OPENAI_API_KEY) {
    return c.json({ error: 'OpenAI API key not configured' }, 500);
  }

  const openai = new OpenAI({
    baseURL: 'https://api.deepseek.com',
    apiKey: env.OPENAI_API_KEY,
  });

  const yoga = createYoga({
    schema,
    context: {
      openai,
      env,
    },
    graphqlEndpoint: '/graphql',
    fetchAPI: {
      Request: Request,
      Response: Response,
    },
  });

  return yoga.handle(c.req.raw, c);
});

// 导出默认处理器
export default app;