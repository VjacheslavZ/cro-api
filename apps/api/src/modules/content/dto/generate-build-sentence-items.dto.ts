import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const GENERATE_PROMPT_MAX_LENGTH = 2000;
export const GENERATE_MAX_AMOUNT = 20;
export const GENERATE_MAX_COLLECTIONS = 10;
export const GENERATE_MAX_EXCLUDE_SENTENCES = 20;
export const GENERATE_EXCLUDE_SENTENCE_MAX_LENGTH = 300;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class GenerateBuildSentenceItemsDto {
  @ApiProperty({
    maxLength: GENERATE_PROMPT_MAX_LENGTH,
    description: 'What the sentences should be about; sent to the model as the user message',
  })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(GENERATE_PROMPT_MAX_LENGTH)
  prompt: string;

  @ApiProperty({ minimum: 1, maximum: GENERATE_MAX_AMOUNT, description: 'Sentences wanted' })
  @IsInt()
  @Min(1)
  @Max(GENERATE_MAX_AMOUNT)
  amount: number;

  @ApiPropertyOptional({
    type: [String],
    maxItems: GENERATE_MAX_COLLECTIONS,
    description: 'Admin dictionary collections whose words the sentences must use',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(GENERATE_MAX_COLLECTIONS)
  @IsUUID('all', { each: true })
  collectionIds?: string[];

  @ApiPropertyOptional({
    type: [String],
    maxItems: GENERATE_MAX_EXCLUDE_SENTENCES,
    description:
      'Croatian sentences that must not be returned (for example the other preview items)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(GENERATE_MAX_EXCLUDE_SENTENCES)
  @IsString({ each: true })
  @MaxLength(GENERATE_EXCLUDE_SENTENCE_MAX_LENGTH, { each: true })
  excludeSentences?: string[];
}

export class GeneratedBuildSentenceWordDto {
  @ApiProperty()
  wordHr: string;

  @ApiProperty({ description: '0-based, no gaps' })
  position: number;

  @ApiProperty({ type: [String], description: 'Exactly 5 when enough valid distractors exist' })
  distractors: string[];

  @ApiProperty({ type: String, nullable: true, description: 'Distractor Set used first, if any' })
  distractorSetName: string | null;

  @ApiProperty({ type: [String], description: 'Set words plus every valid LLM suggestion' })
  distractorOptions: string[];
}

export class GeneratedCollectionWordDto {
  @ApiProperty({ description: 'The word as stored in the collection' })
  wordHr: string;

  @ApiProperty({ description: 'The form used in the sentence' })
  usedAs: string;

  @ApiProperty()
  collectionId: string;

  @ApiProperty({ description: 'The collection nameEn' })
  collectionName: string;
}

export class GeneratedBuildSentenceItemDto {
  @ApiProperty({ description: 'The words joined by single spaces' })
  sentenceHr: string;

  @ApiProperty()
  translationRu: string;

  @ApiProperty()
  translationUk: string;

  @ApiProperty()
  translationEn: string;

  @ApiProperty({ type: [GeneratedBuildSentenceWordDto] })
  words: GeneratedBuildSentenceWordDto[];

  @ApiProperty({ type: [GeneratedCollectionWordDto] })
  collectionWords: GeneratedCollectionWordDto[];
}

export class GenerateShortfallDto {
  @ApiProperty({ description: 'Missing items whose candidates were duplicates' })
  duplicates: number;

  @ApiProperty({ description: 'Missing items the model left out or got wrong' })
  invalid: number;
}

export class GenerateBuildSentenceItemsResponseDto {
  @ApiProperty()
  requested: number;

  @ApiProperty({ type: [GeneratedBuildSentenceItemDto] })
  items: GeneratedBuildSentenceItemDto[];

  @ApiProperty({ type: GenerateShortfallDto })
  shortfall: GenerateShortfallDto;
}
