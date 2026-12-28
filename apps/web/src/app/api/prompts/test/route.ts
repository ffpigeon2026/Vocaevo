import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { writeRuntimeLog } from '@/modules/logs/service';
import { testPromptTemplate } from '@/modules/llm/gateway';
import { isPromptKey } from '@/modules/prompts/defaults';

const schema = z.object({
  key: z.string(),
  systemPrompt: z.string().trim().min(1).max(8000),
  userPrompt: z.string().trim().min(1).max(8000),
  variables: z.record(z.string(), z.string().max(8000)).default({}),
});

export async function POST(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const input = await parseBody(request, schema);
    if (!isPromptKey(input.key)) {
      return NextResponse.json({ error: '提示词不存在' }, { status: 404 });
    }
    const result = await testPromptTemplate(
      input.key,
      { systemPrompt: input.systemPrompt, userPrompt: input.userPrompt },
      input.variables ?? {},
    );
    if (!result.ok) {
      if (result.failure.code !== 'missing_api_key') {
        await writeRuntimeLog(user.id, {
          level: 'warn',
          category: 'ai',
          event: 'prompt_test_failed',
          message: `提示词测试失败：${result.failure.message}`,
          details: {
            key: input.key,
            reasonCode: result.failure.code,
            reasonMessage: result.failure.message,
            httpStatus: result.failure.status ?? null,
          },
        });
      }
      return NextResponse.json({ error: result.failure.message }, { status: 400 });
    }
    return NextResponse.json({ data: result.data });
  } catch (error) {
    return apiError(error);
  }
}
