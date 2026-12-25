import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  Search,
  Thermometer,
  Truck,
  X,
} from 'lucide-react';
import {
  AssetStatus,
  SupplyChainAsset,
  UserRole,
} from '../types/fabric';
import { formatTimestamp, shortHash } from '../lib/crypto';
import {
  canRunAssetAction,
  getOrg,
  getPersona,
  getVisibleAssetsForRole,
  isTempOutOfRange,
} from '../lib/fabricEngine';

export type ShipmentActionType =
  | 'create'
  | 'dispatch'
  | 'checkpoint'
  | 'deliver'
  | 'excursion'
  | 'recall';

interface WorldStateViewProps {
  assets: SupplyChainAsset[];
  activeRole: UserRole;
  blockCount: number;
  chainValid: boolean;
  onAction: (mode: ShipmentActionType, asset: SupplyChainAsset | null) => void;
  onOpenRoleMatrix: () => void;
  onJumpToBlock: (blockNumber: number) => void;
}

const STATUS_META: Record<AssetStatus, { textClass: string; icon: React.ReactNode }> = {
  Manufactured: { textClass: 'text-slate-700', icon: <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" /> },
  'Quality Verified': { textClass: 'text-emerald-700', icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> },
  'Awaiting Pickup': { textClass: 'text-amber-700', icon: <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" /> },
  'In Transit': { textClass: 'text-blue-700', icon: <Truck className="w-3.5 h-3.5 text-blue-600 shrink-0" /> },
  Delivered: { textClass: 'text-emerald-800', icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" /> },
  'Excursion Flagged': { textClass: 'text-red-700', icon: <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" /> },
  Recalled: { textClass: 'text-red-800', icon: <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" /> },
};

const JOURNEY_STEPS = ['Created', 'In Transit', 'Arriving', 'Delivered'];

function getJourneyStep(status: AssetStatus): number {
  switch (status) {
    case 'Manufactured':
    case 'Quality Verified':
    case 'Awaiting Pickup':
      return 0;
    case 'In Transit':
      return 1;
    case 'Excursion Flagged':
    case 'Recalled':
      return 2;
    case 'Delivered':
      return 3;
  }
}

export const WorldStateView: React.FC<WorldStateViewProps> = ({
  assets,
  activeRole,
  blockCount,
  chainValid,
  onAction,
  onOpenRoleMatrix,
  onJumpToBlock,
}) => {
  const persona = getPersona(activeRole);
  const visibleAssets = useMemo(
    () => getVisibleAssetsForRole(assets, activeRole),
    [assets, activeRole]
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ATTENTION' | 'ACTIVE' | 'DELIVERED'>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(visibleAssets[0]?.assetId ?? null);
  const [showTechProof, setShowTechProof] = useState(false);

  // Keep the detail panel pointed at a lot the active role is allowed to see,
  // while respecting an explicit close (selectedId === null) until the user picks again.
  useEffect(() => {
    setSelectedId((previous) => {
      if (previous === null) return null;
      return visibleAssets.some((asset) => asset.assetId === previous)
        ? previous
        : visibleAssets[0]?.assetId ?? null;
    });
  }, [visibleAssets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleAssets.filter((asset) => {
      const matchesStatus =
        statusFilter === 'ALL'
          ? true
          : statusFilter === 'ATTENTION'
          ? asset.status === 'Excursion Flagged' || asset.status === 'Recalled' || isTempOutOfRange(asset)
          : statusFilter === 'DELIVERED'
          ? asset.status === 'Delivered'
          : asset.status === 'Awaiting Pickup' || asset.status === 'In Transit' || asset.status === 'Quality Verified';
      const matchesQuery =
        !q ||
        asset.assetId.toLowerCase().includes(q) ||
        asset.name.toLowerCase().includes(q) ||
        asset.batchNumber.toLowerCase().includes(q) ||
        asset.location.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [visibleAssets, statusFilter, search]);

  const selectedAsset = useMemo(() => {
    if (!selectedId) return null;
    return visibleAssets.find((a) => a.assetId === selectedId) ?? null;
  }, [visibleAssets, selectedId]);

  const hiddenCount = assets.length - visibleAssets.length;
  const alertCount = visibleAssets.filter(
    (a) => a.status === 'Excursion Flagged' || a.status === 'Recalled' || isTempOutOfRange(a)
  ).length;
  const inTransitCount = visibleAssets.filter((a) => a.status === 'In Transit').length;
  const waitingPickupCount = visibleAssets.filter((a) => a.status === 'Awaiting Pickup').length;

  // Tailored action message for the currently logged-in role
  const roleQueueItem = useMemo(() => {
    if (activeRole === 'manufacturer') {
      const alertLot = visibleAssets.find((a) => a.status === 'Excursion Flagged');
      if (alertLot) {
        return {
          title: `${alertLot.name} has a temperature excursion (${alertLot.temperatureC.toFixed(1)}°C)`,
          detail: 'Review the carrier checkpoint log and decide whether to issue a recall.',
          ctaLabel: 'Review & Recall',
          action: () => onAction('recall', alertLot),
          urgent: true,
        };
      }
      const staged = visibleAssets.find((a) => a.status === 'Awaiting Pickup');
      if (staged) {
        return {
          title: `${staged.name} is cleared by QA and awaiting dispatch`,
          detail: 'Hand custody to Meridian Cold Freight (LogisticsMSP) to start transit tracking.',
          ctaLabel: 'Dispatch Lot',
          action: () => onAction('dispatch', staged),
          urgent: false,
        };
      }
    }
    if (activeRole === 'logistics') {
      const active = visibleAssets.find((a) => a.status === 'In Transit');
      if (active) {
        return {
          title: `Next checkpoint due for ${active.name}`,
          detail: `Currently at ${active.location} (${active.temperatureC.toFixed(1)}°C, safe ${active.minTempC}–${active.maxTempC}°C).`,
          ctaLabel: 'Log Checkpoint',
          action: () => onAction('checkpoint', active),
          urgent: false,
        };
      }
    }
    if (activeRole === 'retailer') {
      const inbound = visibleAssets.find((a) => a.ownerMsp === 'LogisticsMSP' && a.status === 'In Transit');
      if (inbound) {
        return {
          title: `Incoming shipment ready for receiving check: ${inbound.name}`,
          detail: 'Verify seal and temperature upon arrival to confirm delivery into Zurich Central Depot.',
          ctaLabel: 'Confirm Delivery',
          action: () => onAction('deliver', inbound),
          urgent: false,
        };
      }
    }
    if (activeRole === 'auditor' && alertCount > 0) {
      const alertLot = visibleAssets.find((a) => a.status === 'Excursion Flagged');
      return {
        title: `${alertCount} shipment${alertCount === 1 ? '' : 's'} flagged for compliance review`,
        detail: `${alertLot?.name} exceeded ${alertLot?.maxTempC}°C during transit. Read-only audit mode is active.`,
        ctaLabel: 'Inspect Block Proof',
        action: () => alertLot && onJumpToBlock(alertLot.history[alertLot.history.length - 1].blockNumber),
        urgent: true,
      };
    }
    return null;
  }, [activeRole, visibleAssets, alertCount, onAction, onJumpToBlock]);

  return (
    <div className="space-y-6">
      {/* Signed-in role summary & actionable banner */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-semibold text-slate-900">{persona.fullName}</span>
            <span aria-hidden="true">·</span>
            <span>{persona.title}</span>
            <span aria-hidden="true">·</span>
            <span>{persona.orgShortName}</span>
            {hiddenCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <Lock className="w-3 h-3" />
                  {hiddenCount} lot{hiddenCount === 1 ? '' : 's'} hidden from your role
                </span>
              </>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-700">{persona.accessSummary}</p>
        </div>

        <button
          onClick={onOpenRoleMatrix}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 self-start lg:self-auto"
        >
          View Permissions Matrix
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Role-specific pending task callout */}
      {roleQueueItem && (
        <div
          className={`border rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            roleQueueItem.urgent
              ? 'bg-red-50/70 border-red-200'
              : 'bg-blue-50/60 border-blue-200'
          }`}
        >
          <div className="flex items-start gap-3">
            {roleQueueItem.urgent ? (
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            ) : (
              <Clock className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            )}
            <div>
              <p className={`text-sm font-semibold ${roleQueueItem.urgent ? 'text-red-900' : 'text-slate-900'}`}>
                {roleQueueItem.title}
              </p>
              <p className={`text-xs mt-0.5 ${roleQueueItem.urgent ? 'text-red-800' : 'text-slate-600'}`}>
                {roleQueueItem.detail}
              </p>
            </div>
          </div>
          <button
            onClick={roleQueueItem.action}
            className={`px-4 py-2 text-xs font-medium text-white rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
              roleQueueItem.urgent
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            {roleQueueItem.ctaLabel}
          </button>
        </div>
      )}

      {/* Business-friendly KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Visible Shipments</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
            {visibleAssets.length}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {activeRole === 'auditor' ? 'Full channel visibility' : `Scoped to ${persona.orgShortName}`}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Cold-Chain Alerts</p>
          <p className={`mt-1 text-2xl font-semibold tabular-nums ${alertCount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {alertCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {alertCount > 0 ? 'Out-of-range temperature' : 'All shipments within limits'}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">In Transit / Staged</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
            {inTransitCount + waitingPickupCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {waitingPickupCount} awaiting pickup · {inTransitCount} moving
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Record Integrity</p>
          <p className={`mt-1 text-lg font-semibold flex items-center gap-1.5 ${chainValid ? 'text-emerald-700' : 'text-red-700'}`}>
            {chainValid ? (
              <>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Tamper-Free
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Tampered
              </>
            )}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {blockCount} sealed ledger blocks
          </p>
        </div>
      </div>

      {/* Main Split: Shipments Table + Meaningful Story Drawer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className={`bg-white border border-slate-200 rounded-lg overflow-hidden ${selectedAsset ? 'xl:col-span-7' : 'xl:col-span-12'}`}>
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product, lot, or city"
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'ATTENTION', label: `Alerts (${alertCount})` },
                { id: 'ACTIVE', label: 'In Progress' },
                { id: 'DELIVERED', label: 'Delivered' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="text-sm font-medium text-slate-900">No shipments match this view</p>
              <p className="mt-1 text-sm text-slate-500">
                {activeRole === 'retailer'
                  ? 'Shipments appear here once dispatched toward Zurich Central Depot.'
                  : 'Try clearing your filter or switching to a different role.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 pl-5 pr-3 whitespace-nowrap">Shipment</th>
                    <th className="py-3 px-3 whitespace-nowrap">Stage &amp; Location</th>
                    <th className="py-3 px-3 whitespace-nowrap">Current Holder</th>
                    <th className="py-3 pl-3 pr-5 whitespace-nowrap text-right">Cold Chain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filtered.map((asset) => {
                    const isSelected = selectedAsset?.assetId === asset.assetId;
                    const meta = STATUS_META[asset.status];
                    const breached = isTempOutOfRange(asset);
                    return (
                      <tr
                        key={asset.assetId}
                        tabIndex={0}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => setSelectedId(asset.assetId)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setSelectedId(asset.assetId);
                          }
                        }}
                        className={`cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                          isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-3">
                          <div className="font-medium text-slate-900">{asset.name}</div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {asset.quantity.toLocaleString()} {asset.unit} · {asset.assetId}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textClass}`}>
                            {meta.icon}
                            {asset.status}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{asset.location}</div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="text-slate-900 text-sm">{getOrg(asset.ownerMsp).shortName}</div>
                          <div className="text-xs text-slate-500">Updated {asset.updatedAt.slice(5, 10)}</div>
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className={`font-mono text-sm font-medium tabular-nums ${breached ? 'text-red-700' : 'text-emerald-700'}`}>
                            {asset.temperatureC.toFixed(1)}°C
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {breached ? 'Out of range' : `Safe ${asset.minTempC}–${asset.maxTempC}°C`}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Shipment Story & Role-Gated Action Panel */}
        {selectedAsset && (
          <aside className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-500">
                  {selectedAsset.category} · {selectedAsset.batchNumber}
                </p>
                <h2 className="mt-0.5 text-base font-semibold text-slate-900">
                  {selectedAsset.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {selectedAsset.quantity.toLocaleString()} {selectedAsset.unit} · Currently held by{' '}
                  <span className="font-medium text-slate-800">{getOrg(selectedAsset.ownerMsp).shortName}</span>
                </p>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                aria-label="Close detail panel"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Visual 4-Step Shipment Progress */}
            <div className="px-5 py-4 border-b border-slate-200">
              <div className="grid grid-cols-4 gap-2">
                {JOURNEY_STEPS.map((label, idx) => {
                  const currentStep = getJourneyStep(selectedAsset.status);
                  const isAlert =
                    idx === 2 && (selectedAsset.status === 'Excursion Flagged' || selectedAsset.status === 'Recalled');
                  const done = idx <= currentStep && !isAlert;
                  return (
                    <div key={label} className="space-y-1.5">
                      <div
                        className={`h-1.5 rounded-full ${
                          isAlert ? 'bg-red-600' : done ? 'bg-blue-700' : 'bg-slate-200'
                        }`}
                      />
                      <div
                        className={`text-[11px] font-medium ${
                          isAlert ? 'text-red-700' : done ? 'text-slate-900' : 'text-slate-400'
                        }`}
                      >
                        {isAlert ? (selectedAsset.status === 'Recalled' ? 'Recalled' : 'Alert') : label}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Thermometer className="w-3.5 h-3.5 text-slate-400" />
                  Latest reading:{' '}
                  <strong className={isTempOutOfRange(selectedAsset) ? 'text-red-700' : 'text-emerald-700'}>
                    {selectedAsset.temperatureC.toFixed(1)}°C
                  </strong>{' '}
                  (safe {selectedAsset.minTempC}–{selectedAsset.maxTempC}°C)
                </span>
              </div>

              {/* Strictly Role-Based Actions */}
              <div className="mt-4 flex flex-wrap gap-2">
                {canRunAssetAction(selectedAsset, activeRole, 'DispatchToCarrier') && (
                  <button
                    onClick={() => onAction('dispatch', selectedAsset)}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 cursor-pointer whitespace-nowrap"
                  >
                    Dispatch to Carrier
                  </button>
                )}

                {canRunAssetAction(selectedAsset, activeRole, 'LogCheckpoint') && (
                  <button
                    onClick={() => onAction('checkpoint', selectedAsset)}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 cursor-pointer whitespace-nowrap"
                  >
                    Log Checkpoint
                  </button>
                )}

                {canRunAssetAction(selectedAsset, activeRole, 'ConfirmDelivery') && (
                  <button
                    onClick={() => onAction('deliver', selectedAsset)}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 cursor-pointer whitespace-nowrap"
                  >
                    Confirm Delivery
                  </button>
                )}

                {canRunAssetAction(selectedAsset, activeRole, 'FlagExcursion') && (
                  <button
                    onClick={() => onAction('excursion', selectedAsset)}
                    className="px-3.5 py-2 text-xs font-medium text-amber-800 border border-amber-300 bg-amber-50 rounded-md hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                  >
                    Flag Issue
                  </button>
                )}

                {canRunAssetAction(selectedAsset, activeRole, 'RecallAsset') && (
                  <button
                    onClick={() => onAction('recall', selectedAsset)}
                    className="px-3.5 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 cursor-pointer whitespace-nowrap"
                  >
                    Recall Lot
                  </button>
                )}

                {activeRole === 'auditor' && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 py-1">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    Read-only Auditor access — write actions are disabled
                  </span>
                )}
              </div>
            </div>

            {/* Human-Readable Custody Story */}
            <div className="px-5 py-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-slate-900">
                  Shipment Timeline ({selectedAsset.history.length} events)
                </h3>
                <button
                  onClick={() => setShowTechProof((prev) => !prev)}
                  aria-expanded={showTechProof}
                  className="text-xs text-blue-700 hover:underline cursor-pointer"
                >
                  {showTechProof ? 'Hide technical IDs' : 'Show blockchain proof'}
                </button>
              </div>

              <ol className="space-y-4">
                {[...selectedAsset.history].reverse().map((entry, idx) => (
                  <li
                    key={`${entry.txId}-${idx}`}
                    className="pb-4 border-b border-slate-100 last:border-b-0 last:pb-0 text-xs"
                  >
                    <p className="text-slate-900 font-medium leading-snug">{entry.summary}</p>
                    <p className="mt-1 text-slate-600">
                      {entry.location}
                      {entry.temperatureC !== null ? ` · ${entry.temperatureC.toFixed(1)}°C` : ''}
                      {' · '}
                      {entry.actorName} ({getOrg(entry.actorMsp).shortName})
                    </p>
                    {entry.note && <p className="mt-0.5 text-slate-500">{entry.note}</p>}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                      <span>{formatTimestamp(entry.timestamp)}</span>
                      {showTechProof && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            onClick={() => onJumpToBlock(entry.blockNumber)}
                            className="font-mono text-blue-700 hover:underline cursor-pointer"
                          >
                            Block #{entry.blockNumber}
                          </button>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">tx {shortHash(entry.txId, 8, 5)}</span>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
