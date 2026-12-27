import { ApiProperty } from '@nestjs/swagger';
import { ExerciseType, ExerciseTypeProgress, TopicProgress } from '@cro/shared';

/** Swagger shape of {@link ExerciseTypeProgress}. */
export class ExerciseTypeProgressDto implements ExerciseTypeProgress {
  @ApiProperty({ enum: ExerciseType })
  exerciseType: ExerciseType;

  @ApiProperty({ description: 'Items seen in the current cycle that still exist in the topic' })
  done: number;

  @ApiProperty({ description: 'Items of this type that exist in the topic now' })
  total: number;

  @ApiProperty({ description: 'floor(done * 100 / total); 0 when total is 0' })
  percent: number;
}

/** Swagger shape of {@link TopicProgress}. */
export class TopicProgressDto implements TopicProgress {
  @ApiProperty()
  topicId: string;

  @ApiProperty({ description: 'Sum of done over enabled types with total > 0' })
  done: number;

  @ApiProperty({
    description: 'Sum of total over enabled types with total > 0; 0 means no progress to show',
  })
  total: number;

  @ApiProperty({ description: 'floor(done * 100 / total); 0 when total is 0' })
  percent: number;

  @ApiProperty({
    type: [ExerciseTypeProgressDto],
    description: 'Every enabled exercise type of the topic, including types with 0 items',
  })
  exerciseTypes: ExerciseTypeProgressDto[];
}
