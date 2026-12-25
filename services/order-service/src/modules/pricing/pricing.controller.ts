import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AuthUser, CurrentUser, InternalOr, Public } from '@yc/auth-kit';
import { ok, zod } from '@yc/contracts';
import { CatalogService } from './catalog.service';
import { QuoteRequest, quoteRequestSchema } from './pricing.dto';
import { QuoteService } from './quote.service';

/** Pricing endpoints (design 5.7). */
@Controller()
export class PricingController {
  constructor(
    private readonly quotes: QuoteService,
    private readonly catalog: CatalogService,
  ) {}

  /** Calculate a quote: line items, subtotal, tax, fee, total, currency, version. */
  @Post('quotes')
  @HttpCode(200)
  @InternalOr('CUSTOMER', 'ADMIN')
  async create(@Body(zod(quoteRequestSchema)) body: QuoteRequest, @CurrentUser() user?: AuthUser) {
    return ok(await this.quotes.quote(body, user?.role === 'CUSTOMER' ? user.id : null), 'Quote calculated');
  }

  @Get('quotes/:id')
  async get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.quotes.getQuote(id, user));
  }

  /** Active catalog for the apps (Public). */
  @Public()
  @Get('pricing/catalog')
  async publicCatalog() {
    return ok(await this.catalog.getPublicCatalog());
  }
}
