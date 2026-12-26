import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString } from 'class-validator';

import { LLM_PROXY_SCHEMA_NAMES, LlmProxySchemaName } from '../llm-proxy.formats';

export class LlmGenerateDto {
  @ApiProperty()
  @IsString()
  prompt: string;

  @ApiProperty({ enum: LLM_PROXY_SCHEMA_NAMES })
  @IsIn(LLM_PROXY_SCHEMA_NAMES)
  schema: LlmProxySchemaName;
}
