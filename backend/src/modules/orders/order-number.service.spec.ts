import { ConfigService } from '@nestjs/config';
import { OrderNumberService } from './order-number.service.js';

describe('OrderNumberService.localDay', () => {
  const service = new OrderNumberService(
    new ConfigService({ SHOP_TIMEZONE: 'Asia/Phnom_Penh' }) as never,
  );

  it('uses the shop day: 01:30 in Phnom Penh is still "today" there (18:30 UTC yesterday)', () => {
    expect(service.localDay(new Date('2026-12-12T18:30:00Z'))).toBe('20261213');
  });

  it('16:59 UTC is 23:59 in Phnom Penh, same day', () => {
    expect(service.localDay(new Date('2026-12-12T16:59:00Z'))).toBe('20261212');
  });
});
