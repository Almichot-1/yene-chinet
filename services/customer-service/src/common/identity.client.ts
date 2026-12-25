import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { serviceUrl } from '@yc/config';
import { config } from '../config';

export interface IdentityAccount {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: string;
  status: string;
  locale: string;
}

/** Read-only calls to Identity (owner of account name, phone, email). Fail soft. */
@Injectable()
export class IdentityClient {
  private readonly client = new InternalClient({
    caller: config.SERVICE_NAME,
    target: 'identity-service',
    baseUrl: serviceUrl('identity-service'),
    secret: config.INTERNAL_SERVICE_SECRET,
  });

  async getAccount(userId: string): Promise<IdentityAccount | null> {
    try {
      return await this.client.get<IdentityAccount>(`/internal/users/${userId}`);
    } catch {
      return null;
    }
  }

  async listAccounts(params: { ids?: string[]; search?: string; role?: string; page?: number; limit?: number }): Promise<IdentityAccount[]> {
    try {
      const query = new URLSearchParams();
      if (params.ids?.length) query.set('ids', params.ids.join(','));
      if (params.search) query.set('search', params.search);
      if (params.role) query.set('role', params.role);
      query.set('page', String(params.page ?? 1));
      query.set('limit', String(params.limit ?? 100));
      const r = await this.client.get<IdentityAccount[]>(`/internal/users?${query.toString()}`);
      return Array.isArray(r) ? r : [];
    } catch {
      return [];
    }
  }
}
