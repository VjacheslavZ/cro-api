import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { LlmService } from './llm.service';
import { openAiClientProvider } from './openai-client.provider';

@Module({
  imports: [ConfigModule],
  providers: [openAiClientProvider, LlmService],
  exports: [LlmService],
})
export class LlmModule {}
