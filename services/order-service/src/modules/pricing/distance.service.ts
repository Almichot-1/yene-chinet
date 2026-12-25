import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { estimatedRoadKm, LatLng } from '@yc/contracts';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';

export interface DistanceResult {
  distanceKm: number;
  durationMin: number | null;
  estimated: boolean;
  source: 'osrm' | 'haversine';
}

/**
 * Distance from OSRM (design 5.7). If OSRM fails, use straight-line distance times a road
 * factor and mark `estimated: true`. A simple circuit breaker stops hammering a dead OSRM.
 */
@Injectable()
export class DistanceService {
  private failures = 0;
  private openUntil = 0;

  async between(a: LatLng, b: LatLng): Promise<DistanceResult> {
    const fallback = (): DistanceResult => ({
      distanceKm: Math.round(estimatedRoadKm(a, b) * 100) / 100,
      durationMin: null,
      estimated: true,
      source: 'haversine',
    });
    if (!config.OSRM_ENABLED || Date.now() < this.openUntil) return fallback();
    try {
      const url = `${config.OSRM_BASE_URL.replace(/\/$/, '')}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}`;
      const res = await axios.get(url, { params: { overview: 'false' }, timeout: config.OSRM_TIMEOUT_MS });
      const route = res.data?.routes?.[0];
      if (!route || typeof route.distance !== 'number') throw new Error('No route');
      this.failures = 0;
      return {
        distanceKm: Math.round((route.distance / 1000) * 100) / 100,
        durationMin: typeof route.duration === 'number' ? Math.round(route.duration / 60) : null,
        estimated: false,
        source: 'osrm',
      };
    } catch (err: any) {
      this.failures += 1;
      if (this.failures >= 3) {
        this.openUntil = Date.now() + 60_000;
        this.failures = 0;
      }
      logger.warn({ err: err?.message }, 'OSRM unavailable, using estimated distance');
      return fallback();
    }
  }
}
