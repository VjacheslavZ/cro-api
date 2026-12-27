import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { TopicProgress } from '@cro/shared';

import { BetterAuthGuard } from '../auth/guards/better-auth.guard';
import { CurrentUser, UserPayload } from '../../common/decorators/current-user.decorator';
import { ProgressService } from '../progress/progress.service';
import { ExercisesService } from './exercises.service';
import { CreateSessionDto } from './dto/create-session.dto';
import { FinishSessionDto } from './dto/finish-session.dto';
import { ResetCycleDto } from './dto/reset-cycle.dto';
import { TopicProgressDto } from './dto/grammar-progress.response.dto';

@ApiTags('Exercises')
@ApiBearerAuth()
@UseGuards(BetterAuthGuard)
@Controller('exercises')
export class ExercisesController {
  constructor(
    private exercisesService: ExercisesService,
    private progressService: ProgressService,
  ) {}

  @Get('progress')
  @ApiOperation({
    summary: 'Current-cycle progress of the signed-in student for every active topic',
  })
  @ApiOkResponse({ type: [TopicProgressDto] })
  @ApiUnauthorizedResponse({ description: 'No valid student session' })
  async getAllTopicProgress(@CurrentUser() user: UserPayload): Promise<TopicProgress[]> {
    return this.progressService.getAllTopicProgress(user.id);
  }

  @Get('progress/:topicId')
  @ApiOperation({ summary: 'Current-cycle progress of the signed-in student for one topic' })
  @ApiOkResponse({ type: TopicProgressDto })
  @ApiUnauthorizedResponse({ description: 'No valid student session' })
  @ApiNotFoundResponse({ description: 'Topic does not exist or is inactive' })
  async getTopicProgress(
    @CurrentUser() user: UserPayload,
    @Param('topicId') topicId: string,
  ): Promise<TopicProgress> {
    return this.progressService.getTopicProgress(user.id, topicId);
  }

  @Post('sessions')
  @ApiOperation({ summary: 'Create an exercise session' })
  async createSession(@CurrentUser() user: UserPayload, @Body() dto: CreateSessionDto) {
    return this.exercisesService.createSession(user.id, dto.topicId, dto.exerciseType);
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: 'Get session data' })
  async getSession(@CurrentUser() user: UserPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.exercisesService.getSession(user.id, id);
  }

  @Post('sessions/:id/finish')
  @ApiOperation({ summary: 'Finish session and submit results' })
  async finishSession(
    @CurrentUser() user: UserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FinishSessionDto,
  ) {
    return this.exercisesService.finishSession(user.id, id, dto.answers);
  }

  @Post('cycle-reset')
  @ApiOperation({ summary: 'Reset exercise cycle for a topic' })
  async resetCycle(@CurrentUser() user: UserPayload, @Body() dto: ResetCycleDto) {
    return this.exercisesService.resetCycle(user.id, dto.topicId, dto.exerciseType);
  }
}
