import { ApiBody } from '@nestjs/swagger';
import { z } from 'zod';

type OpenApiSchema = Extract<Parameters<typeof ApiBody>[0], { schema: unknown }>['schema'];

/** Converts a shared zod schema into an OpenAPI schema so the docs never drift from validation. */
export function zodToOpenApi(schema: z.ZodType): OpenApiSchema {
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
  }) as Record<string, unknown>;
  return jsonSchema as OpenApiSchema;
}
