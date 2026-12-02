import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService, MongooseHealthIndicator } from '@nestjs/terminus';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly mongoose: MongooseHealthIndicator,
  ) {}

  /**
   * Liveness: the process is up and serving HTTP. Deliberately checks no dependency, so an
   * orchestrator does not restart healthy API instances while MongoDB is down.
   */
  @Get('live')
  @HealthCheck()
  @ApiOkResponse({ description: 'The process is running' })
  live() {
    return this.health.check([]);
  }

  /** Readiness: the instance can serve requests (MongoDB reachable). Route traffic only when OK. */
  @Get('ready')
  @HealthCheck()
  @ApiOkResponse({ description: 'Ready to serve traffic' })
  @ApiServiceUnavailableResponse({ description: 'A dependency is down' })
  ready() {
    return this.checkDependencies();
  }

  /** Same as /health/ready (kept for existing monitors). */
  @Get()
  @HealthCheck()
  check() {
    return this.checkDependencies();
  }

  private checkDependencies() {
    return this.health.check([() => this.mongoose.pingCheck('mongodb', { timeout: 1500 })]);
  }
}
