import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Loader2,
  Plus,
  Edit2,
  Trash2,
  Truck,
  Box,
  Scale,
  DollarSign,
  Sliders,
  Calculator,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table';
import type {
  VehicleCategory,
  Unit,
  QuotePreviewPayload,
  QuotePreviewResult,
} from '../../types/admin';

export function Pricing() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<
    'vehicles' | 'materials' | 'units' | 'rates' | 'rules' | 'simulator'
  >('vehicles');

  // Notification banners
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const clearMessages = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  // Queries
  const { data: catalogResponse, isLoading } = useQuery({
    queryKey: ['pricing-catalog'],
    queryFn: () => adminApi.getPricingCatalog(),
  });

  const catalog = catalogResponse?.data;

  const publishedVersion = catalog?.versions?.find((v) => v.status === 'PUBLISHED');
  const draftVersion = catalog?.versions?.find((v) => v.status === 'DRAFT');

  // Invalidate helper
  const refreshCatalog = () => {
    queryClient.invalidateQueries({ queryKey: ['pricing-catalog'] });
  };

  // ── MODAL STATES ──────────────────────────────────────────────────────────
  // Vehicle modal
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Partial<VehicleCategory> | null>(null);

  // Unit modal
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<Partial<Unit> | null>(null);

  // Material modal
  const [materialModalOpen, setMaterialModalOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<{
    id?: string;
    code: string;
    name: string;
    parentId?: string | null;
    defaultUnitId?: string | null;
    sortOrder: number;
    isActive: boolean;
    units: Array<{ unitId: string; isDefault: boolean; kgPerUnit: number; m3PerUnit: number }>;
  } | null>(null);

  // Rate modal
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [editingRate, setEditingRate] = useState<{
    id?: string;
    materialCategoryId: string;
    unitId: string;
    vehicleCategoryId: string | null;
    rate: number;
    isActive: boolean;
    tiers: Array<{ minQty: number; maxQty: number | null; rate: number }>;
  } | null>(null);

  // New Draft Version modal
  const [draftModalOpen, setDraftModalOpen] = useState(false);
  const [draftNotes, setDraftNotes] = useState('');

  // ── MUTATIONS ─────────────────────────────────────────────────────────────
  const vehicleMutation = useMutation({
    mutationFn: (payload: Partial<VehicleCategory>) => adminApi.upsertVehicleCategory(payload),
    onSuccess: () => {
      refreshCatalog();
      setVehicleModalOpen(false);
      setSuccessMessage('Vehicle category saved successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to save vehicle category'),
  });

  const deleteVehicleMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteVehicleCategory(id),
    onSuccess: () => {
      refreshCatalog();
      setSuccessMessage('Vehicle category removed/deactivated successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to delete vehicle category'),
  });

  const unitMutation = useMutation({
    mutationFn: (payload: Partial<Unit>) => adminApi.upsertUnit(payload),
    onSuccess: () => {
      refreshCatalog();
      setUnitModalOpen(false);
      setSuccessMessage('Unit saved successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to save unit'),
  });

  const deleteUnitMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteUnit(id),
    onSuccess: () => {
      refreshCatalog();
      setSuccessMessage('Unit removed successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to delete unit'),
  });

  const materialMutation = useMutation({
    mutationFn: (payload: any) => adminApi.upsertMaterialCategory(payload),
    onSuccess: () => {
      refreshCatalog();
      setMaterialModalOpen(false);
      setSuccessMessage('Material category saved successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to save material category'),
  });

  const deleteMaterialMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteMaterialCategory(id),
    onSuccess: () => {
      refreshCatalog();
      setSuccessMessage('Material category removed successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to delete material category'),
  });

  const rateMutation = useMutation({
    mutationFn: (payload: any) => adminApi.upsertItemRate(payload),
    onSuccess: () => {
      refreshCatalog();
      setRateModalOpen(false);
      setSuccessMessage('Item rate saved successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to save item rate'),
  });

  const deleteRateMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteItemRate(id),
    onSuccess: () => {
      refreshCatalog();
      setSuccessMessage('Item rate removed successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to delete item rate'),
  });

  const tripRuleMutation = useMutation({
    mutationFn: (payload: { key: string; value: any }) => adminApi.upsertTripRule(payload),
    onSuccess: () => {
      refreshCatalog();
      setSuccessMessage('Trip rule updated successfully');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to save trip rule'),
  });

  const versionMutation = useMutation({
    mutationFn: (notes?: string) => adminApi.createPricingVersion(notes),
    onSuccess: () => {
      refreshCatalog();
      setDraftModalOpen(false);
      setDraftNotes('');
      setSuccessMessage('New draft pricing version created');
    },
    onError: (err: any) => setErrorMessage(err?.response?.data?.message || 'Failed to create pricing version'),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => adminApi.publishPricingVersion(id),
    onSuccess: () => {
      refreshCatalog();
      setSuccessMessage('Pricing version published successfully!');
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.message || 'Validation error while publishing';
      setErrorMessage(msg);
    },
  });

  // ── SIMULATOR STATE ───────────────────────────────────────────────────────
  const [simVehicle, setSimVehicle] = useState('PICKUP');
  const [simDistance, setSimDistance] = useState(12);
  const [simRoad, setSimRoad] = useState('');
  const [simFragile, setSimFragile] = useState(false);
  const [simLiftgate, setSimLiftgate] = useState(false);
  const [simSeasonal, setSimSeasonal] = useState(false);
  const [simDiscount, setSimDiscount] = useState(0);
  const [simItems, setSimItems] = useState<Array<{ materialCategoryId: string; unitId: string; quantity: number }>>([]);
  const [simResult, setSimResult] = useState<QuotePreviewResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const runSimulation = async () => {
    clearMessages();
    setSimLoading(true);
    try {
      const payload: QuotePreviewPayload = {
        vehicleCategory: simVehicle,
        distanceKm: Number(simDistance),
        roadCondition: simRoad.trim() ? simRoad.trim() : null,
        fragile: simFragile,
        requiresLiftgate: simLiftgate,
        seasonal: simSeasonal,
        discount: Number(simDiscount) || 0,
        items: simItems.map((item) => ({
          materialCategoryId: item.materialCategoryId,
          unitId: item.unitId,
          quantity: Number(item.quantity) || 1,
        })),
      };

      const res = await adminApi.previewQuote(payload);
      if (res.data) {
        setSimResult(res.data);
      }
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || 'Failed to generate simulation quote');
    } finally {
      setSimLoading(false);
    }
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pricing Engine Console</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Dynamic construction material logistics pricing, catalog tree, rate tiers, and formula rules.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-muted/60 px-3 py-1.5 rounded-lg border text-xs">
            <span className="font-semibold text-muted-foreground">Published Version:</span>
            <span className="font-mono font-bold text-amber-600 bg-amber-500/10 px-2 py-0.5 rounded">
              {publishedVersion ? `v${publishedVersion.version}` : 'None'}
            </span>
            {draftVersion && (
              <span className="font-mono text-blue-600 bg-blue-500/10 px-2 py-0.5 rounded ml-1">
                Draft: v{draftVersion.version}
              </span>
            )}
          </div>

          {draftVersion ? (
            <Button
              size="sm"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              disabled={publishMutation.isPending}
              onClick={() => {
                clearMessages();
                publishMutation.mutate(draftVersion.id);
              }}
            >
              {publishMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Publish Draft (v{draftVersion.version})
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                clearMessages();
                setDraftModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              New Draft Version
            </Button>
          )}
        </div>
      </div>

      {/* Alerts */}
      {errorMessage && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-lg p-3 flex items-start justify-between">
          <div className="flex items-start gap-2 whitespace-pre-wrap">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button className="text-xs font-semibold ml-4 hover:underline" onClick={() => setErrorMessage(null)}>
            Dismiss
          </button>
        </div>
      )}
      {successMessage && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-sm rounded-lg p-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button className="text-xs font-semibold ml-4 hover:underline" onClick={() => setSuccessMessage(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b pb-2 overflow-x-auto text-sm">
        {[
          { id: 'vehicles', label: 'Vehicles', icon: Truck },
          { id: 'materials', label: 'Materials', icon: Box },
          { id: 'units', label: 'Units', icon: Scale },
          { id: 'rates', label: 'Item Rates', icon: DollarSign },
          { id: 'rules', label: 'Trip Rules', icon: Sliders },
          { id: 'simulator', label: 'Simulator', icon: Calculator },
        ].map((t) => {
          const Icon = t.icon;
          const isActive = tab === t.id;
          return (
            <Button
              key={t.id}
              variant={isActive ? 'default' : 'ghost'}
              size="sm"
              className={`flex items-center gap-2 ${isActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}
              onClick={() => {
                clearMessages();
                setTab(t.id as any);
              }}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </Button>
          );
        })}
      </div>

      {/* ── VEHICLES TAB ─────────────────────────────────────────────────── */}
      {tab === 'vehicles' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Vehicle Categories</CardTitle>
              <CardDescription>Base fares, minimum floor, per-km rates, and capacities.</CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setEditingVehicle({
                  code: '',
                  name: '',
                  baseFare: 1000,
                  minimumFare: 1000,
                  perKmRate: 25,
                  defaultWeightKg: 1000,
                  defaultVolumeM3: 3,
                  minimumVolumeM3: null,
                  minimumVolumeEnforcement: 'BLOCK',
                  isActive: true,
                  sortOrder: (catalog?.vehicles?.length ?? 0) + 1,
                });
                setVehicleModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add Vehicle
            </Button>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">Base Fare</TableHead>
                  <TableHead className="text-right">Min Fare</TableHead>
                  <TableHead className="text-right">Per Km Rate</TableHead>
                  <TableHead className="text-right">Payload Limit</TableHead>
                  <TableHead className="text-right">Volume Limit</TableHead>
                  <TableHead className="text-right">Min Volume</TableHead>
                  <TableHead className="text-center">Min Rule</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(catalog?.vehicles ?? []).map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono font-semibold">{v.code}</TableCell>
                    <TableCell>{v.name}</TableCell>
                    <TableCell className="text-right font-mono">{v.baseFare.toLocaleString()} ETB</TableCell>
                    <TableCell className="text-right font-mono">{v.minimumFare.toLocaleString()} ETB</TableCell>
                    <TableCell className="text-right font-mono">{v.perKmRate} ETB/km</TableCell>
                    <TableCell className="text-right font-mono">
                      {v.defaultWeightKg ? `${v.defaultWeightKg.toLocaleString()} kg` : '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {v.defaultVolumeM3 ? `${v.defaultVolumeM3} m³` : '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {v.minimumVolumeM3 ? `${v.minimumVolumeM3} m³` : '—'}
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-muted text-muted-foreground">
                        {v.minimumVolumeM3 ? (v.minimumVolumeEnforcement ?? 'BLOCK') : '—'}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          v.isActive ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {v.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => {
                          setEditingVehicle({ ...v });
                          setVehicleModalOpen(true);
                        }}
                      >
                        <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive"
                        onClick={() => {
                          if (confirm(`Remove/Deactivate vehicle category ${v.code}?`)) {
                            deleteVehicleMutation.mutate(v.id);
                          }
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* ── MATERIALS TAB ────────────────────────────────────────────────── */}
      {tab === 'materials' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Material Tree & Units</CardTitle>
              <CardDescription>
                Catalog categories, subcategories, conversion factors (kg/m³ per unit), and default measuring units.
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setEditingMaterial({
                  code: '',
                  name: '',
                  parentId: null,
                  defaultUnitId: null,
                  sortOrder: (catalog?.materials?.length ?? 0) + 1,
                  isActive: true,
                  units: [],
                });
                setMaterialModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add Material Node
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {(catalog?.materials ?? []).filter((m) => !m.parentId).map((parent) => (
              <div key={parent.id} className="border rounded-lg p-4 bg-card space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-base">{parent.name}</span>
                    <span className="text-xs text-muted-foreground">
                      Allowed Units:{' '}
                      {(parent.units ?? [])
                        .map((u) => `${u.unit?.symbol || u.unit?.name || u.unitId}${u.isDefault ? ' (Default)' : ''}`)
                        .join(', ') || 'None'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-xs h-8"
                      onClick={() => {
                        setEditingMaterial({
                          code: '',
                          name: '',
                          parentId: parent.id,
                          defaultUnitId: null,
                          sortOrder: (parent.children?.length ?? 0) + 1,
                          isActive: true,
                          units: (parent.units ?? []).map((u) => ({
                            unitId: u.unitId,
                            isDefault: u.isDefault,
                            kgPerUnit: u.kgPerUnit,
                            m3PerUnit: u.m3PerUnit,
                          })),
                        });
                        setMaterialModalOpen(true);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" /> Add Subcategory
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingMaterial({
                          id: parent.id,
                          code: parent.code,
                          name: parent.name,
                          parentId: null,
                          defaultUnitId: parent.defaultUnitId ?? null,
                          sortOrder: parent.sortOrder ?? 0,
                          isActive: parent.isActive,
                          units: (parent.units ?? []).map((u) => ({
                            unitId: u.unitId,
                            isDefault: u.isDefault,
                            kgPerUnit: u.kgPerUnit,
                            m3PerUnit: u.m3PerUnit,
                          })),
                        });
                        setMaterialModalOpen(true);
                      }}
                    >
                      <Edit2 className="h-3.5 w-3.5 mr-1" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => {
                        if (confirm(`Delete material category "${parent.name}"?`)) {
                          deleteMaterialMutation.mutate(parent.id);
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Subcategories */}
                {parent.children && parent.children.length > 0 && (
                  <div className="ml-6 border-l-2 border-muted pl-4 space-y-2">
                    <div className="text-xs font-semibold text-muted-foreground">Subcategories:</div>
                    {parent.children.map((child) => (
                      <div
                        key={child.id}
                        className="flex items-center justify-between text-sm py-1.5 px-3 rounded bg-muted/40"
                      >
                        <div className="flex items-center gap-2">
                          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                          <span className="font-medium">{child.name}</span>
                          <span className="text-xs text-muted-foreground ml-2">
                            {(child.units ?? []).map((u) => u.unit?.symbol || u.unit?.name || u.unitId).join(', ') || 'Inherits parent units'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => {
                              setEditingMaterial({
                                id: child.id,
                                code: child.code,
                                name: child.name,
                                parentId: parent.id,
                                defaultUnitId: child.defaultUnitId ?? null,
                                sortOrder: child.sortOrder ?? 0,
                                isActive: child.isActive,
                                units: (child.units ?? []).map((u) => ({
                                  unitId: u.unitId,
                                  isDefault: u.isDefault,
                                  kgPerUnit: u.kgPerUnit,
                                  m3PerUnit: u.m3PerUnit,
                                })),
                              });
                              setMaterialModalOpen(true);
                            }}
                          >
                            <Edit2 className="h-3 w-3" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-destructive"
                            onClick={() => {
                              if (confirm(`Delete subcategory "${child.name}"?`)) {
                                deleteMaterialMutation.mutate(child.id);
                              }
                            }}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* ── UNITS TAB ────────────────────────────────────────────────────── */}
      {tab === 'units' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Measuring Units</CardTitle>
              <CardDescription>Units of measurement supported across material loads.</CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setEditingUnit({ code: '', name: '', symbol: '', allowDecimals: true, isActive: true });
                setUnitModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add Unit
            </Button>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Symbol</TableHead>
                  <TableHead>Allow Decimals</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(catalog?.units ?? []).map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>{u.name}</TableCell>
                    <TableCell className="font-mono">{u.symbol}</TableCell>
                    <TableCell>{u.allowDecimals ? 'Yes (e.g. 2.5 m³)' : 'No (whole numbers)'}</TableCell>
                    <TableCell className="text-center">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          u.isActive ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => {
                          setEditingUnit({ ...u });
                          setUnitModalOpen(true);
                        }}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive"
                        onClick={() => {
                          if (confirm(`Delete unit "${u.name}"?`)) {
                            deleteUnitMutation.mutate(u.id);
                          }
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* ── ITEM RATES TAB ───────────────────────────────────────────────── */}
      {tab === 'rates' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Item Rates & Quantity Tiers</CardTitle>
              <CardDescription>
                Base unit pricing per material and vehicle category, with 4-step precedence.
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setEditingRate({
                  materialCategoryId: catalog?.materials?.[0]?.id || '',
                  unitId: catalog?.units?.[0]?.id || '',
                  vehicleCategoryId: null,
                  rate: 100,
                  isActive: true,
                  tiers: [],
                });
                setRateModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add Item Rate
            </Button>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Material</TableHead>
                  <TableHead>Unit</TableHead>
                  <TableHead>Vehicle Scope</TableHead>
                  <TableHead className="text-right">Base Rate</TableHead>
                  <TableHead>Quantity Tiers</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(catalog?.rates ?? []).map((r) => {
                  const mat = catalog?.materials?.find((m) => m.id === r.materialCategoryId);
                  const unt = catalog?.units?.find((u) => u.id === r.unitId);
                  const veh = catalog?.vehicles?.find((v) => v.id === r.vehicleCategoryId);

                  return (
                    <TableRow key={r.id}>
                      <TableCell className="font-semibold">{mat?.name || r.materialCategoryId}</TableCell>
                      <TableCell className="font-mono">{unt?.symbol || unt?.name || r.unitId}</TableCell>
                      <TableCell>
                        <span
                          className={`text-xs px-2 py-0.5 rounded font-medium ${
                            veh ? 'bg-amber-500/10 text-amber-700 font-mono' : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {veh ? veh.name : 'ALL Vehicles'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-mono font-bold">{r.rate} ETB</TableCell>
                      <TableCell>
                        {r.tiers && r.tiers.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {r.tiers.map((t, idx) => (
                              <span key={idx} className="text-xs bg-muted px-2 py-0.5 rounded font-mono">
                                ≥{t.minQty} {unt?.symbol}: {t.rate} ETB
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Standard</span>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                            r.isActive ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {r.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right space-x-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          onClick={() => {
                            setEditingRate({
                              id: r.id,
                              materialCategoryId: r.materialCategoryId,
                              unitId: r.unitId,
                              vehicleCategoryId: r.vehicleCategoryId ?? null,
                              rate: r.rate,
                              isActive: r.isActive,
                              tiers: (r.tiers ?? []).map((t) => ({
                                minQty: t.minQty,
                                maxQty: t.maxQty ?? null,
                                rate: t.rate,
                              })),
                            });
                            setRateModalOpen(true);
                          }}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive"
                          onClick={() => {
                            if (confirm('Delete this item rate?')) {
                              deleteRateMutation.mutate(r.id);
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* ── TRIP RULES TAB ───────────────────────────────────────────────── */}
      {tab === 'rules' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Platform & Tax Rates</CardTitle>
              <CardDescription>Statutory taxes and platform operational fees.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {['vatRate', 'platformFeeRate', 'returnDistanceChargeable', 'seasonalRate'].map((key) => {
                const rule = catalog?.rules?.find((r) => r.key === key);
                const val = rule?.value;

                return (
                  <div key={key} className="flex items-center justify-between border-b pb-3">
                    <div>
                      <div className="font-mono text-sm font-semibold">{key}</div>
                      <div className="text-xs text-muted-foreground">
                        {key === 'vatRate' && 'VAT Rate (e.g. 0.15 for 15%)'}
                        {key === 'platformFeeRate' && 'Platform Service Fee F (e.g. 0.05 for 5%)'}
                        {key === 'returnDistanceChargeable' && 'Whether driver return leg is charged (default false)'}
                        {key === 'seasonalRate' && 'Demand / Seasonal surcharge multiplier'}
                      </div>
                    </div>
                    <div className="w-32">
                      {typeof val === 'boolean' ? (
                        <select
                          className="w-full border rounded px-2 py-1 text-sm bg-background"
                          value={String(val)}
                          onChange={(e) => {
                            tripRuleMutation.mutate({ key, value: e.target.value === 'true' });
                          }}
                        >
                          <option value="false">False</option>
                          <option value="true">True</option>
                        </select>
                      ) : (
                        <input
                          type="number"
                          step="0.01"
                          className="w-full border rounded px-2 py-1 text-sm bg-background text-right font-mono"
                          defaultValue={val !== undefined ? Number(val) : 0}
                          onBlur={(e) => {
                            const num = Number(e.target.value);
                            if (num !== val) {
                              tripRuleMutation.mutate({ key, value: num });
                            }
                          }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Service & Road Surcharges</CardTitle>
              <CardDescription>Handling services (H) and difficult road adjustments (A).</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {['serviceFees', 'roadAdjustments'].map((key) => {
                const rule = catalog?.rules?.find((r) => r.key === key);
                const rawObj = rule?.value && typeof rule.value === 'object' ? rule.value : {};

                return (
                  <div key={key} className="space-y-2 border-b pb-4">
                    <div className="font-mono text-sm font-semibold">{key} (JSON / Key-Value)</div>
                    <textarea
                      rows={4}
                      className="w-full border rounded p-2 text-xs font-mono bg-background"
                      defaultValue={JSON.stringify(rawObj, null, 2)}
                      onBlur={(e) => {
                        try {
                          const parsed = JSON.parse(e.target.value);
                          if (JSON.stringify(parsed) !== JSON.stringify(rawObj)) {
                            tripRuleMutation.mutate({ key, value: parsed });
                          }
                        } catch {
                          setErrorMessage(`Invalid JSON syntax in ${key}`);
                        }
                      }}
                    />
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── SIMULATOR TAB ────────────────────────────────────────────────── */}
      {tab === 'simulator' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle>Trip Simulator</CardTitle>
              <CardDescription>Preview reference pricing with multi-item loads before publishing.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div>
                <label className="text-xs font-semibold block mb-1">Vehicle Category</label>
                <select
                  className="w-full border rounded px-3 py-1.5 text-sm bg-background"
                  value={simVehicle}
                  onChange={(e) => setSimVehicle(e.target.value)}
                >
                  {(catalog?.vehicles ?? []).map((v) => (
                    <option key={v.code} value={v.code}>
                      {v.name} ({v.code}) — Base {v.baseFare} ETB, {v.perKmRate} ETB/km
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold block mb-1">Drivable Distance (km)</label>
                  <input
                    type="number"
                    className="w-full border rounded px-3 py-1.5 text-sm bg-background font-mono"
                    value={simDistance}
                    onChange={(e) => setSimDistance(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Road Condition (A)</label>
                  <input
                    type="text"
                    placeholder="e.g. mixed road"
                    className="w-full border rounded px-3 py-1.5 text-sm bg-background"
                    value={simRoad}
                    onChange={(e) => setSimRoad(e.target.value)}
                  />
                </div>
              </div>

              {/* Items list */}
              <div className="space-y-2 border rounded-lg p-3 bg-muted/20">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs">Trip Items:</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      const firstMat = catalog?.materials?.[0];
                      const firstUnit = firstMat?.units?.[0]?.unitId || catalog?.units?.[0]?.id || '';
                      setSimItems([...simItems, { materialCategoryId: firstMat?.id || '', unitId: firstUnit, quantity: 1 }]);
                    }}
                  >
                    <Plus className="h-3 w-3 mr-1" /> Add Item
                  </Button>
                </div>

                {simItems.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No items added. Click "Add Item" above.</p>
                ) : (
                  simItems.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <select
                        className="flex-1 border rounded px-2 py-1 text-xs bg-background"
                        value={item.materialCategoryId}
                        onChange={(e) => {
                          const matId = e.target.value;
                          const mat = catalog?.materials?.find((m) => m.id === matId);
                          const unitId = mat?.units?.[0]?.unitId || catalog?.units?.[0]?.id || '';
                          const updated = [...simItems];
                          updated[idx] = { ...updated[idx], materialCategoryId: matId, unitId };
                          setSimItems(updated);
                        }}
                      >
                        {(catalog?.materials ?? []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>

                      <select
                        className="w-24 border rounded px-2 py-1 text-xs bg-background font-mono"
                        value={item.unitId}
                        onChange={(e) => {
                          const updated = [...simItems];
                          updated[idx] = { ...updated[idx], unitId: e.target.value };
                          setSimItems(updated);
                        }}
                      >
                        {(catalog?.units ?? []).map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.symbol}
                          </option>
                        ))}
                      </select>

                      <input
                        type="number"
                        step="any"
                        className="w-16 border rounded px-2 py-1 text-xs font-mono text-right bg-background"
                        value={item.quantity}
                        onChange={(e) => {
                          const updated = [...simItems];
                          updated[idx] = { ...updated[idx], quantity: Number(e.target.value) };
                          setSimItems(updated);
                        }}
                      />

                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        onClick={() => {
                          setSimItems(simItems.filter((_, i) => i !== idx));
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))
                )}
              </div>

              {/* Options */}
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simFragile}
                    onChange={(e) => setSimFragile(e.target.checked)}
                  />
                  Fragile (+300)
                </label>
                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simLiftgate}
                    onChange={(e) => setSimLiftgate(e.target.checked)}
                  />
                  Liftgate (+250)
                </label>
                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simSeasonal}
                    onChange={(e) => setSimSeasonal(e.target.checked)}
                  />
                  Seasonal
                </label>
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Discount L (ETB)</label>
                <input
                  type="number"
                  className="w-full border rounded px-3 py-1.5 text-xs font-mono bg-background"
                  value={simDiscount}
                  onChange={(e) => setSimDiscount(Number(e.target.value))}
                />
              </div>

              <Button
                className="w-full mt-4 bg-primary text-primary-foreground"
                disabled={simLoading || simItems.length === 0}
                onClick={runSimulation}
              >
                {simLoading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Calculate Reference Quote
              </Button>
            </CardContent>
          </Card>

          {/* Results card */}
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle>Simulation Breakdown</CardTitle>
              <CardDescription>Real-time calculation output from the pricing engine.</CardDescription>
            </CardHeader>
            <CardContent>
              {simResult ? (
                <div className="space-y-4">
                  {/* Status Banner */}
                  <div
                    className={`p-3 rounded-lg flex items-center justify-between text-sm ${
                      simResult.status === 'OK'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                        : simResult.status === 'CAPACITY_EXCEEDED'
                        ? 'bg-destructive/10 text-destructive border border-destructive/30'
                        : 'bg-amber-500/10 text-amber-700 border border-amber-500/30'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {simResult.status === 'OK' && <CheckCircle2 className="h-4 w-4" />}
                      {simResult.status === 'CAPACITY_EXCEEDED' && <AlertTriangle className="h-4 w-4" />}
                      {simResult.status === 'MANUAL_REVIEW' && <AlertCircle className="h-4 w-4" />}
                      <span>Status: {simResult.status}</span>
                    </div>
                    <span className="font-mono text-xs">Confidence: {simResult.confidence}</span>
                  </div>

                  {simResult.warnings?.length > 0 && (
                    <div className="bg-amber-500/10 text-amber-800 text-xs p-2.5 rounded border border-amber-500/30 space-y-1">
                      {simResult.warnings.map((w, idx) => (
                        <div key={idx}>• {w}</div>
                      ))}
                    </div>
                  )}

                  {/* High level figures */}
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="border rounded p-2 bg-muted/30">
                      <div className="text-xs text-muted-foreground">Reference (Pref)</div>
                      <div className="font-mono font-bold text-base mt-1">
                        {simResult.breakdown.subtotal.toLocaleString()} ETB
                      </div>
                    </div>
                    <div className="border rounded p-2 bg-muted/30">
                      <div className="text-xs text-muted-foreground">VAT (15%)</div>
                      <div className="font-mono font-bold text-base mt-1">
                        {simResult.breakdown.vat.toLocaleString()} ETB
                      </div>
                    </div>
                    <div className="border rounded p-2 bg-muted/30">
                      <div className="text-xs text-muted-foreground">Platform Fee (F)</div>
                      <div className="font-mono font-bold text-base mt-1">
                        {simResult.breakdown.platformFee.toLocaleString()} ETB
                      </div>
                    </div>
                    <div className="border rounded p-2 bg-amber-500/10 border-amber-500/30">
                      <div className="text-xs font-semibold text-amber-700">Total (T)</div>
                      <div className="font-mono font-bold text-lg text-amber-700 mt-1">
                        {simResult.breakdown.total.toLocaleString()} ETB
                      </div>
                    </div>
                  </div>

                  {/* Formula Breakdown Table */}
                  <Table className="text-xs font-mono">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Component</TableHead>
                        <TableHead>Details</TableHead>
                        <TableHead className="text-right">Charge</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell className="font-sans font-medium">Base Fare B(v)</TableCell>
                        <TableCell>{simResult.vehicleCategory?.name}</TableCell>
                        <TableCell className="text-right">{simResult.breakdown.base} ETB</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-sans font-medium">Distance D × R(v)</TableCell>
                        <TableCell>{simResult.distanceKm} km</TableCell>
                        <TableCell className="text-right">{simResult.breakdown.distance} ETB</TableCell>
                      </TableRow>

                      {simResult.breakdown.items.map((it, idx) => (
                        <TableRow key={idx}>
                          <TableCell className="font-sans font-medium pl-6 text-muted-foreground">
                            ↳ Item: {it.materialName}
                          </TableCell>
                          <TableCell>
                            {it.quantity} {catalog?.units?.find((u) => u.id === it.unitId)?.symbol || it.unitCode} @ {it.appliedRate ?? 'None'} ETB ({it.rateSource})
                          </TableCell>
                          <TableCell className="text-right">{it.lineTotal ?? 0} ETB</TableCell>
                        </TableRow>
                      ))}

                      {simResult.breakdown.services > 0 && (
                        <TableRow>
                          <TableCell className="font-sans font-medium">Services (H)</TableCell>
                          <TableCell>Requested extras</TableCell>
                          <TableCell className="text-right">{simResult.breakdown.services} ETB</TableCell>
                        </TableRow>
                      )}

                      {simResult.breakdown.adjustments > 0 && (
                        <TableRow>
                          <TableCell className="font-sans font-medium">Road Adjustment (A)</TableCell>
                          <TableCell>{simRoad || 'Access adjustment'}</TableCell>
                          <TableCell className="text-right">{simResult.breakdown.adjustments} ETB</TableCell>
                        </TableRow>
                      )}

                      {simResult.breakdown.discounts > 0 && (
                        <TableRow>
                          <TableCell className="font-sans font-medium">Discounts (L)</TableCell>
                          <TableCell>Applied promotional discount</TableCell>
                          <TableCell className="text-right text-emerald-600">
                            -{simResult.breakdown.discounts} ETB
                          </TableCell>
                        </TableRow>
                      )}

                      <TableRow className="border-t font-bold">
                        <TableCell className="font-sans">Subtotal (Pref)</TableCell>
                        <TableCell>
                          {simResult.breakdown.minimumApplied ? 'Vehicle Minimum Fare applied' : 'Raw formula total'}
                        </TableCell>
                        <TableCell className="text-right">{simResult.breakdown.subtotal} ETB</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>

                  {/* Capacity meters */}
                  {simResult.capacity && (
                    <div className="border rounded-lg p-3 bg-muted/20 space-y-1.5 text-xs">
                      <div className="font-semibold text-muted-foreground">Capacity Verification:</div>
                      <div className="flex justify-between font-mono">
                        <span>Total Weight: {simResult.capacity.weightKg.toLocaleString()} kg</span>
                        <span className="text-muted-foreground">
                          Limit: {simResult.capacity.maxWeightKg ? `${simResult.capacity.maxWeightKg.toLocaleString()} kg` : 'Unlimited'}
                        </span>
                      </div>
                      <div className="flex justify-between font-mono">
                        <span>Total Volume: {simResult.capacity.volumeM3} m³</span>
                        <span className="text-muted-foreground">
                          Limit: {simResult.capacity.maxVolumeM3 ? `${simResult.capacity.maxVolumeM3} m³` : 'Unlimited'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-16 text-muted-foreground space-y-2">
                  <Calculator className="h-10 w-10 mx-auto stroke-1" />
                  <p>Configure parameters on the left and run a simulation to inspect the itemized pricing output.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── MODALS ────────────────────────────────────────────────────────── */}

      {/* Vehicle Modal */}
      <Dialog open={vehicleModalOpen} onOpenChange={setVehicleModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingVehicle?.id ? 'Edit Vehicle Category' : 'Add Vehicle Category'}</DialogTitle>
            <DialogDescription>Configure base dispatch fare, per-km rates, capacities, and minimum volume rules.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2 text-sm">
            <div>
              <label className="text-xs font-semibold block mb-1">Code</label>
              <input
                className="w-full border rounded px-3 py-1.5 uppercase font-mono"
                value={editingVehicle?.code || ''}
                disabled={Boolean(editingVehicle?.id)}
                onChange={(e) => setEditingVehicle({ ...editingVehicle, code: e.target.value.toUpperCase() })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Name</label>
              <input
                className="w-full border rounded px-3 py-1.5"
                value={editingVehicle?.name || ''}
                onChange={(e) => setEditingVehicle({ ...editingVehicle, name: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Base Fare B(v) (ETB)</label>
              <input
                type="number"
                className="w-full border rounded px-3 py-1.5 font-mono"
                value={editingVehicle?.baseFare ?? 1000}
                onChange={(e) => setEditingVehicle({ ...editingVehicle, baseFare: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Minimum Fare Pmin (ETB)</label>
              <input
                type="number"
                className="w-full border rounded px-3 py-1.5 font-mono"
                value={editingVehicle?.minimumFare ?? 1000}
                onChange={(e) => setEditingVehicle({ ...editingVehicle, minimumFare: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Rate Per Km R(v) (ETB)</label>
              <input
                type="number"
                className="w-full border rounded px-3 py-1.5 font-mono"
                value={editingVehicle?.perKmRate ?? 25}
                onChange={(e) => setEditingVehicle({ ...editingVehicle, perKmRate: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Sort Order</label>
              <input
                type="number"
                className="w-full border rounded px-3 py-1.5 font-mono"
                value={editingVehicle?.sortOrder ?? 1}
                onChange={(e) => setEditingVehicle({ ...editingVehicle, sortOrder: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Payload Limit (kg)</label>
              <input
                type="number"
                className="w-full border rounded px-3 py-1.5 font-mono"
                value={editingVehicle?.defaultWeightKg ?? ''}
                onChange={(e) =>
                  setEditingVehicle({
                    ...editingVehicle,
                    defaultWeightKg: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Volume Limit (m³)</label>
              <input
                type="number"
                className="w-full border rounded px-3 py-1.5 font-mono"
                value={editingVehicle?.defaultVolumeM3 ?? ''}
                onChange={(e) =>
                  setEditingVehicle({
                    ...editingVehicle,
                    defaultVolumeM3: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Minimum Volume (m³)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                className="w-full border rounded px-3 py-1.5 font-mono"
                placeholder="No minimum"
                value={editingVehicle?.minimumVolumeM3 ?? ''}
                onChange={(e) =>
                  setEditingVehicle({
                    ...editingVehicle,
                    minimumVolumeM3: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Minimum Volume Rule</label>
              <select
                className="w-full border rounded px-3 py-1.5"
                value={editingVehicle?.minimumVolumeEnforcement ?? 'BLOCK'}
                onChange={(e) =>
                  setEditingVehicle({
                    ...editingVehicle,
                    minimumVolumeEnforcement: e.target.value as VehicleCategory['minimumVolumeEnforcement'],
                  })
                }
              >
                <option value="BLOCK">Block booking</option>
                <option value="WARN">Warn but allow</option>
                <option value="OFF">Ignore minimum</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="flex items-center gap-2 cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={editingVehicle?.isActive ?? true}
                  onChange={(e) => setEditingVehicle({ ...editingVehicle, isActive: e.target.checked })}
                />
                <span className="text-xs font-semibold">Active at launch</span>
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVehicleModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={vehicleMutation.isPending || !editingVehicle?.code || !editingVehicle?.name}
              onClick={() => {
                if (editingVehicle) vehicleMutation.mutate(editingVehicle);
              }}
            >
              {vehicleMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Category
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unit Modal */}
      <Dialog open={unitModalOpen} onOpenChange={setUnitModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingUnit?.id ? 'Edit Measuring Unit' : 'Add Measuring Unit'}</DialogTitle>
            <DialogDescription>Define a standard measuring unit across the catalog.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 py-2 text-sm">
            <div className="col-span-2">
              <label className="text-xs font-semibold block mb-1">Symbol</label>
              <input
                className="w-full border rounded px-3 py-1.5 font-mono"
                value={editingUnit?.symbol || ''}
                onChange={(e) => setEditingUnit({ ...editingUnit, symbol: e.target.value })}
              />
            </div>
            <div className="col-span-2">
              <label className="text-xs font-semibold block mb-1">Full Name</label>
              <input
                className="w-full border rounded px-3 py-1.5"
                value={editingUnit?.name || ''}
                onChange={(e) => setEditingUnit({ ...editingUnit, name: e.target.value })}
              />
            </div>
            <div className="col-span-2 flex items-center gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingUnit?.allowDecimals ?? true}
                  onChange={(e) => setEditingUnit({ ...editingUnit, allowDecimals: e.target.checked })}
                />
                <span className="text-xs font-semibold">Allow Decimals (e.g. 1.5)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingUnit?.isActive ?? true}
                  onChange={(e) => setEditingUnit({ ...editingUnit, isActive: e.target.checked })}
                />
                <span className="text-xs font-semibold">Active</span>
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUnitModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={unitMutation.isPending || !editingUnit?.symbol || !editingUnit?.name}
              onClick={() => {
                if (editingUnit) unitMutation.mutate(editingUnit);
              }}
            >
              {unitMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Unit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Material Modal */}
      <Dialog open={materialModalOpen} onOpenChange={setMaterialModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingMaterial?.id ? 'Edit Material Node' : 'Add Material Node'}</DialogTitle>
            <DialogDescription>Configure category hierarchy and allowed measuring units with weight/volume factors.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-sm">
            <div>
              <label className="text-xs font-semibold block mb-1">Name</label>
              <input
                className="w-full border rounded px-3 py-1.5"
                value={editingMaterial?.name || ''}
                onChange={(e) => setEditingMaterial({ ...editingMaterial!, name: e.target.value })}
              />
            </div>

            <div>
              <label className="text-xs font-semibold block mb-1">Parent Category (leave empty for root category)</label>
              <select
                className="w-full border rounded px-3 py-1.5 text-sm bg-background"
                value={editingMaterial?.parentId || ''}
                onChange={(e) => setEditingMaterial({ ...editingMaterial!, parentId: e.target.value || null })}
              >
                <option value="">(None — Top-Level Category)</option>
                {(catalog?.materials ?? [])
                  .filter((m) => !m.parentId && m.id !== editingMaterial?.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>

            {/* Units Config */}
            <div className="space-y-2 border rounded-lg p-3 bg-muted/20">
              <div className="text-xs font-semibold">Allowed Measuring Units & Capacity Factors:</div>
              {(catalog?.units ?? []).map((u) => {
                const existingLink = editingMaterial?.units.find((link) => link.unitId === u.id);
                const isSelected = Boolean(existingLink);

                return (
                  <div key={u.id} className="flex items-center gap-3 p-2 border rounded bg-card text-xs">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setEditingMaterial({
                            ...editingMaterial!,
                            units: [
                              ...editingMaterial!.units,
                              { unitId: u.id, isDefault: editingMaterial!.units.length === 0, kgPerUnit: 1000, m3PerUnit: 1 },
                            ],
                          });
                        } else {
                          setEditingMaterial({
                            ...editingMaterial!,
                            units: editingMaterial!.units.filter((link) => link.unitId !== u.id),
                          });
                        }
                      }}
                    />
                    <span className="w-24 font-bold">{u.name} ({u.symbol})</span>

                    {isSelected && (
                      <div className="flex items-center gap-3 ml-auto">
                        <label className="flex items-center gap-1 font-mono">
                          <span>kg/unit:</span>
                          <input
                            type="number"
                            className="w-20 border rounded px-1.5 py-0.5 text-right font-mono"
                            value={existingLink?.kgPerUnit ?? 0}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setEditingMaterial({
                                ...editingMaterial!,
                                units: editingMaterial!.units.map((link) =>
                                  link.unitId === u.id ? { ...link, kgPerUnit: val } : link
                                ),
                              });
                            }}
                          />
                        </label>
                        <label className="flex items-center gap-1 font-mono">
                          <span>m³/unit:</span>
                          <input
                            type="number"
                            step="any"
                            className="w-16 border rounded px-1.5 py-0.5 text-right font-mono"
                            value={existingLink?.m3PerUnit ?? 0}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setEditingMaterial({
                                ...editingMaterial!,
                                units: editingMaterial!.units.map((link) =>
                                  link.unitId === u.id ? { ...link, m3PerUnit: val } : link
                                ),
                              });
                            }}
                          />
                        </label>
                        <label className="flex items-center gap-1">
                          <input
                            type="radio"
                            name="defaultUnit"
                            checked={existingLink?.isDefault ?? false}
                            onChange={() => {
                              setEditingMaterial({
                                ...editingMaterial!,
                                defaultUnitId: u.id,
                                units: editingMaterial!.units.map((link) => ({
                                  ...link,
                                  isDefault: link.unitId === u.id,
                                })),
                              });
                            }}
                          />
                          <span>Default</span>
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMaterialModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={materialMutation.isPending || !editingMaterial?.name}
              onClick={() => {
                if (editingMaterial) materialMutation.mutate(editingMaterial);
              }}
            >
              {materialMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Material
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Item Rate Modal */}
      <Dialog open={rateModalOpen} onOpenChange={setRateModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingRate?.id ? 'Edit Item Rate' : 'Add Item Rate'}</DialogTitle>
            <DialogDescription>Define rate per unit and optional volume/quantity price tiers.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-sm">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold block mb-1">Material</label>
                <select
                  className="w-full border rounded px-3 py-1.5 text-sm bg-background"
                  value={editingRate?.materialCategoryId || ''}
                  onChange={(e) => setEditingRate({ ...editingRate!, materialCategoryId: e.target.value })}
                >
                  {(catalog?.materials ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Unit</label>
                <select
                  className="w-full border rounded px-3 py-1.5 text-sm bg-background font-mono"
                  value={editingRate?.unitId || ''}
                  onChange={(e) => setEditingRate({ ...editingRate!, unitId: e.target.value })}
                >
                  {(catalog?.units ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.symbol})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold block mb-1">Vehicle Category</label>
                <select
                  className="w-full border rounded px-3 py-1.5 text-sm bg-background font-mono"
                  value={editingRate?.vehicleCategoryId || ''}
                  onChange={(e) => setEditingRate({ ...editingRate!, vehicleCategoryId: e.target.value || null })}
                >
                  <option value="">(All Vehicles — Fallback Rate)</option>
                  {(catalog?.vehicles ?? []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Base Rate (ETB / unit)</label>
                <input
                  type="number"
                  className="w-full border rounded px-3 py-1.5 font-mono"
                  value={editingRate?.rate ?? 100}
                  onChange={(e) => setEditingRate({ ...editingRate!, rate: Number(e.target.value) })}
                />
              </div>
            </div>

            {/* Quantity Tiers Builder */}
            <div className="space-y-2 border rounded-lg p-3 bg-muted/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Quantity Tiers (Optional):</span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => {
                    setEditingRate({
                      ...editingRate!,
                      tiers: [...(editingRate?.tiers || []), { minQty: 10, maxQty: null, rate: (editingRate?.rate ?? 100) * 0.9 }],
                    });
                  }}
                >
                  <Plus className="h-3 w-3 mr-1" /> Add Tier
                </Button>
              </div>

              {(!editingRate?.tiers || editingRate.tiers.length === 0) ? (
                <p className="text-xs text-muted-foreground italic">No tiers configured. Base rate applies to all quantities.</p>
              ) : (
                editingRate.tiers.map((t, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Min Qty:</span>
                    <input
                      type="number"
                      className="w-20 border rounded px-2 py-1 font-mono text-right"
                      value={t.minQty}
                      onChange={(e) => {
                        const updated = [...editingRate.tiers];
                        updated[idx] = { ...updated[idx], minQty: Number(e.target.value) };
                        setEditingRate({ ...editingRate, tiers: updated });
                      }}
                    />
                    <span className="text-muted-foreground">Max Qty (null for ∞):</span>
                    <input
                      type="number"
                      placeholder="∞"
                      className="w-20 border rounded px-2 py-1 font-mono text-right"
                      value={t.maxQty !== null ? t.maxQty : ''}
                      onChange={(e) => {
                        const val = e.target.value ? Number(e.target.value) : null;
                        const updated = [...editingRate.tiers];
                        updated[idx] = { ...updated[idx], maxQty: val };
                        setEditingRate({ ...editingRate, tiers: updated });
                      }}
                    />
                    <span className="text-muted-foreground">Rate:</span>
                    <input
                      type="number"
                      className="w-20 border rounded px-2 py-1 font-mono text-right"
                      value={t.rate}
                      onChange={(e) => {
                        const updated = [...editingRate.tiers];
                        updated[idx] = { ...updated[idx], rate: Number(e.target.value) };
                        setEditingRate({ ...editingRate, tiers: updated });
                      }}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive"
                      onClick={() => {
                        setEditingRate({
                          ...editingRate,
                          tiers: editingRate.tiers.filter((_, i) => i !== idx),
                        });
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRateModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={rateMutation.isPending || !editingRate?.materialCategoryId || !editingRate?.unitId}
              onClick={() => {
                if (editingRate) rateMutation.mutate(editingRate);
              }}
            >
              {rateMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Item Rate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New Draft Version Modal */}
      <Dialog open={draftModalOpen} onOpenChange={setDraftModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New Draft Pricing Version</DialogTitle>
            <DialogDescription>
              Create a new draft revision to stage rates, vehicle parameters, and trip rules before publishing.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <label className="text-xs font-semibold block mb-1">Revision Notes</label>
            <textarea
              rows={3}
              className="w-full border rounded p-2 text-sm bg-background"
              placeholder="e.g. Updated Isuzu base fare and added new cement bag rates"
              value={draftNotes}
              onChange={(e) => setDraftNotes(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraftModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={versionMutation.isPending}
              onClick={() => versionMutation.mutate(draftNotes)}
            >
              {versionMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Create Draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
