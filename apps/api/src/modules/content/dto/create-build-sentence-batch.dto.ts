import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export const BATCH_MAX_ITEMS = 20;
export const BATCH_DISTRACTORS_PER_WORD = 5;
export const BATCH_WORD_MAX_LENGTH = 50;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimEach = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value;

export class BuildSentenceBatchWordDto {
  @ApiProperty({ maxLength: BATCH_WORD_MAX_LENGTH })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(BATCH_WORD_MAX_LENGTH)
  wordHr: string;

  @ApiProperty({ description: 'Positions of an item are exactly 0..n-1' })
  @IsInt()
  @Min(0)
  position: number;

  @ApiProperty({
    type: [String],
    minItems: BATCH_DISTRACTORS_PER_WORD,
    maxItems: BATCH_DISTRACTORS_PER_WORD,
    description: 'Exactly 5, none equal to the word, no repeats (case-insensitive)',
  })
  @Transform(trimEach)
  @IsArray()
  @ArrayMinSize(BATCH_DISTRACTORS_PER_WORD)
  @ArrayMaxSize(BATCH_DISTRACTORS_PER_WORD)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(BATCH_WORD_MAX_LENGTH, { each: true })
  distractors: string[];
}

export class BuildSentenceBatchItemDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  translationRu: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  translationUk: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  translationEn: string;

  @ApiProperty({ type: [BuildSentenceBatchWordDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BuildSentenceBatchWordDto)
  words: BuildSentenceBatchWordDto[];
}

export class CreateBuildSentenceBatchDto {
  @ApiProperty({
    type: [BuildSentenceBatchItemDto],
    minItems: 1,
    maxItems: BATCH_MAX_ITEMS,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BATCH_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => BuildSentenceBatchItemDto)
  items: BuildSentenceBatchItemDto[];
}
