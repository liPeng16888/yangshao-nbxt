import { Module } from '@nestjs/common'
import { CustomersModule } from '../customers/customers.module'
import { ExpressSamplesController } from './express-samples.controller'
import { ExpressSamplesService } from './express-samples.service'

@Module({
  imports: [CustomersModule],
  controllers: [ExpressSamplesController],
  providers: [ExpressSamplesService]
})
export class ExpressSamplesModule {}
