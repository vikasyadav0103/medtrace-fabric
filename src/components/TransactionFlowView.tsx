import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Lock,
  Play,
  Power,
  RotateCcw,
} from 'lucide-react';
import {
  ChaincodeFunction,
  EndorsementPolicyId,
  MspId,
  SimulationOutcome,
  SimulationRun,
  SupplyChainAsset,
  TransactionDraft,
  UserRole,
} from '../types/fabric';
import {
  ENDORSEMENT_POLICIES,
  ENDORSING_ORGS,
  ROLE_PERSONAS,
  getPersona,
  getVisibleAssetsForRole,
} from '../lib/fabricEngine';

interface TransactionFlowViewProps {
  assets: SupplyChainAsset[];
  activeRole: UserRole;
  peerOnline: Record<MspId, boolean>;
  policyId: EndorsementPolicyId;
  lastSimulation: SimulationRun | null;
  onTogglePeer: (mspId: MspId) => void;
  onChangePolicy: (policyId: EndorsementPolicyId) => void;
  onSwitchRole: (role: UserRole) => void;
  onRunSimulation: (draft: TransactionDraft) => Promise<SimulationOutcome>;
  onOpenBlock: (blockNumber: number) => void;
}

const FUNCTIONS: Array<{ id: ChaincodeFunction; label: string; allowedRole: string }> = [
  { id: 'CreateAsset', label: 'Create Batch', allowedRole: 'Manufacturer' },
  { id: 'DispatchToCarrier', label: 'Dispatch to Carrier', allowedRole: 'Manufacturer' },
  { id: 'LogCheckpoint', label: 'Log Checkpoint', allowedRole: 'Logistics' },
  { id: 'ConfirmDelivery', label: 'Confirm Delivery', allowedRole: 'Retailer' },
  { id: 'FlagExcursion', label: 'Flag Excursion', allowedRole: 'Logistics / Retailer' },
  { id: 'RecallAsset', label: 'Recall Batch', allowedRole: 'Manufacturer' },
];

const FLOW_ROLES = ROLE_PERSONAS.filter((persona) => persona.allowedTabs.includes('flow'));
const STAGED_STATUSES: SupplyChainAsset['status'][] = [
  'Manufactured',
  'Quality Verified',
  'Awaiting Pickup',
];
const CUSTODY_STATUSES: SupplyChainAsset['status'][] = ['In Transit', 'Excursion Flagged'];

interface FlowFormState {
  fn: ChaincodeFunction;
  assetId: string;
  name: string;
  category: string;
  batchNumber: string;
  quantity: number;
  unit: string;
  location: string;
  temperatureC: number;
  minTempC: number;
  maxTempC: number;
  note: string;
}

function makeLotId(): string {
  return `LOT-2026-${String(Math.floor(200 + Math.random() * 799))}`;
}

function createDefaults(): FlowFormState {
  return {
    fn: 'CreateAsset',
    assetId: makeLotId(),
    name: 'Pediatric Flu Vaccine Crate',
    category: 'Cold-Chain Biologics',
    batchNumber: 'BN-6410-CH',
    quantity: 900,
    unit: 'doses',
    location: 'Basel Plant A',
    temperatureC: 3.6,
    minTempC: 2.0,
    maxTempC: 8.0,
    note: 'QA released and staged for carrier pickup.',
  };
}

function defaultNoteFor(fn: ChaincodeFunction): string {
  switch (fn) {
    case 'DispatchToCarrier':
      return 'Handed to Meridian Cold Freight in a sealed trailer.';
    case 'LogCheckpoint':
      return 'Reefer unit inspected; seals intact.';
    case 'ConfirmDelivery':
      return 'Receiving inspection completed and accepted.';
    case 'FlagExcursion':
      return 'Temperature or quality issue recorded during handling.';
    case 'RecallAsset':
      return 'Quarantined pending QA compliance review.';
    default:
      return '';
  }
}

function pickDefaultAsset(
  fn: ChaincodeFunction,
  candidates: SupplyChainAsset[]
): SupplyChainAsset | undefined {
  switch (fn) {
    case 'DispatchToCarrier':
      return (
        candidates.find(
          (asset) => asset.ownerMsp === 'ManufacturerMSP' && STAGED_STATUSES.includes(asset.status)
        ) ??
        candidates.find((asset) => asset.ownerMsp === 'ManufacturerMSP') ??
        candidates[0]
      );
    case 'LogCheckpoint':
    case 'ConfirmDelivery':
      return (
        candidates.find(
          (asset) => asset.ownerMsp === 'LogisticsMSP' && CUSTODY_STATUSES.includes(asset.status)
        ) ??
        candidates.find((asset) => asset.ownerMsp === 'LogisticsMSP') ??
        candidates[0]
      );
    case 'FlagExcursion':
      return (
        candidates.find((asset) => asset.status === 'In Transit') ??
        candidates.find((asset) => asset.status === 'Awaiting Pickup') ??
        candidates[0]
      );
    case 'RecallAsset':
      return (
        candidates.find(
          (asset) => asset.originMsp === 'ManufacturerMSP' && asset.status !== 'Recalled'
        ) ?? candidates[0]
      );
    default:
      return candidates[0];
  }
}

function applyTargetToForm(
  previous: FlowFormState,
  target: SupplyChainAsset,
  fn: ChaincodeFunction = previous.fn
): FlowFormState {
  return {
    ...previous,
    fn,
    assetId: target.assetId,
    name: target.name,
    category: target.category,
    batchNumber: target.batchNumber,
    quantity: target.quantity,
    unit: target.unit,
    location: target.location,
    temperatureC:
      fn === 'FlagExcursion'
        ? Number((target.maxTempC + 2.2).toFixed(1))
        : target.temperatureC,
    minTempC: target.minTempC,
    maxTempC: target.maxTempC,
    note: defaultNoteFor(fn),
  };
}

function configureFormForFunction(
  fn: ChaincodeFunction,
  role: UserRole,
  assets: SupplyChainAsset[]
): FlowFormState {
  if (fn === 'CreateAsset') {
    return createDefaults();
  }
  const visibleAssets = getVisibleAssetsForRole(assets, role);
  const target = pickDefaultAsset(fn, visibleAssets) ?? visibleAssets[0];
  if (!target) {
    return { ...createDefaults(), fn };
  }
  return applyTargetToForm(createDefaults(), target, fn);
}

export const TransactionFlowView: React.FC<TransactionFlowViewProps> = ({
  assets,
  activeRole,
  peerOnline,
  policyId,
  lastSimulation,
  onTogglePeer,
  onChangePolicy,
  onSwitchRole,
  onRunSimulation,
  onOpenBlock,
}) => {
  const persona = getPersona(activeRole);
  const visibleAssets = useMemo(
    () => getVisibleAssetsForRole(assets, activeRole),
    [assets, activeRole]
  );

  const [form, setForm] = useState<FlowFormState>(() => {
    const firstAllowed = getPersona(activeRole).allowedActions[0] ?? 'ConfirmDelivery';
    return configureFormForFunction(firstAllowed, activeRole, assets);
  });
  const [running, setRunning] = useState(false);
  const [revealedStage, setRevealedStage] = useState<number>(lastSimulation ? 4 : 0);

  const previousRoleRef = useRef<UserRole>(activeRole);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  // Switching accounts resets the tester to an action the new role is allowed to attempt.
  useEffect(() => {
    if (previousRoleRef.current === activeRole) return;
    previousRoleRef.current = activeRole;
    const firstAllowed = getPersona(activeRole).allowedActions[0] ?? 'ConfirmDelivery';
    clearTimers();
    setRunning(false);
    setForm(configureFormForFunction(firstAllowed, activeRole, assets));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only on account switch
  }, [activeRole]);

  // Keep the selected lot valid when the ledger changes (new lot, recall, reset demo data).
  useEffect(() => {
    if (form.fn === 'CreateAsset' || visibleAssets.length === 0) return;
    if (visibleAssets.some((asset) => asset.assetId === form.assetId)) return;
    setForm(configureFormForFunction(form.fn, activeRole, assets));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-clamp only if the chosen lot disappeared
  }, [visibleAssets, form.fn, form.assetId, activeRole, assets]);

  useEffect(() => {
    if (!running && lastSimulation) {
      setRevealedStage(4);
    }
  }, [lastSimulation, running]);

  const handleFnChange = (nextFn: ChaincodeFunction) => {
    clearTimers();
    setRunning(false);
    setForm(configureFormForFunction(nextFn, activeRole, assets));
  };

  const handleAssetSelect = (nextAssetId: string) => {
    const target =
      visibleAssets.find((asset) => asset.assetId === nextAssetId) ??
      assets.find((asset) => asset.assetId === nextAssetId);
    if (!target) return;
    setForm((previous) => applyTargetToForm(previous, target));
  };

  const isRoleAllowed = persona.allowedActions.includes(form.fn);
  const onlineCount = ENDORSING_ORGS.filter((o) => peerOnline[o.mspId]).length;
  const activePolicy = ENDORSEMENT_POLICIES.find((p) => p.id === policyId) ?? ENDORSEMENT_POLICIES[0];

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (running) return;

    clearTimers();
    setRunning(true);
    setRevealedStage(1);

    try {
      await onRunSimulation({
        fn: form.fn,
        assetId: form.assetId,
        name: form.name,
        category: form.category,
        batchNumber: form.batchNumber,
        quantity: form.quantity,
        unit: form.unit,
        location: form.location,
        temperatureC: form.temperatureC,
        minTempC: form.minTempC,
        maxTempC: form.maxTempC,
        note: form.note,
      });

      const schedule = (callback: () => void, delayMs: number) => {
        timersRef.current.push(window.setTimeout(callback, delayMs));
      };
      schedule(() => setRevealedStage(2), 140);
      schedule(() => setRevealedStage(3), 290);
      schedule(() => {
        setRevealedStage(4);
        setRunning(false);
        timersRef.current = [];
      }, 440);
    } catch {
      clearTimers();
      setRevealedStage(4);
      setRunning(false);
    }
  };

  const stages = lastSimulation
    ? [
        { index: 1, title: '1. Signed Request', subtitle: 'Role certificate attached', ok: lastSimulation.stages.propose.ok, detail: lastSimulation.stages.propose.detail },
        { index: 2, title: '2. Role & Peer Check', subtitle: 'Chaincode verifies RBAC', ok: lastSimulation.stages.endorse.ok, detail: lastSimulation.stages.endorse.detail },
        { index: 3, title: '3. Ordering', subtitle: 'Batch sealed into block', ok: lastSimulation.stages.order.ok, detail: lastSimulation.stages.order.detail },
        { index: 4, title: '4. Ledger Commit', subtitle: 'World state updated', ok: lastSimulation.stages.commit.ok, detail: lastSimulation.stages.commit.detail },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Peer Endorsers & Policy */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Endorsing Organizations ({onlineCount}/{ENDORSING_ORGS.length} online)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Toggle peers offline or test an unauthorized action below to see how Fabric blocks bad requests.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start lg:self-auto" role="group" aria-label="Endorsement policy">
            {ENDORSEMENT_POLICIES.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={policyId === p.id}
                onClick={() => onChangePolicy(p.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                  policyId === p.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {ENDORSING_ORGS.map((org) => {
            const isOnline = peerOnline[org.mspId];
            return (
              <div key={org.mspId} className="px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">{org.shortName}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {isOnline ? 'Ready to verify & sign' : 'Offline — cannot endorse'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-pressed={isOnline}
                  aria-label={`${org.shortName} peer ${isOnline ? 'online' : 'offline'}`}
                  onClick={() => onTogglePeer(org.mspId)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border cursor-pointer shrink-0 ${
                    isOnline
                      ? 'text-emerald-700 border-emerald-200 bg-emerald-50 hover:bg-emerald-100'
                      : 'text-slate-600 border-slate-300 bg-slate-100 hover:bg-slate-200'
                  }`}
                >
                  <Power className="w-3 h-3" />
                  {isOnline ? 'On' : 'Off'}
                </button>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50/60 text-xs text-slate-600">
          Active rule: {activePolicy.description}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Form */}
        <form
          onSubmit={handleSimulate}
          className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Test a Role Action</h2>
              <select
                aria-label="Act as role"
                value={activeRole}
                onChange={(e) => onSwitchRole(e.target.value as UserRole)}
                className="text-xs bg-slate-50 border border-slate-200 rounded px-2 py-1 focus:outline-none focus:border-blue-600"
              >
                {FLOW_ROLES.map((p) => (
                  <option key={p.id} value={p.id}>
                    As {p.fullName.split(' ')[0]} ({p.orgShortName})
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              You can intentionally pick a restricted action to verify Fabric rejects unauthorized roles.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Chaincode action">
            {FUNCTIONS.map((item) => {
              const allowed = persona.allowedActions.includes(item.id);
              const selected = form.fn === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={selected}
                  onClick={() => handleFnChange(item.id)}
                  className={`text-left px-3 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                    selected
                      ? allowed
                        ? 'border-blue-600 bg-blue-50/70 text-blue-900'
                        : 'border-red-400 bg-red-50/70 text-red-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-medium flex items-center justify-between gap-1">
                    <span className="truncate">{item.label}</span>
                    {!allowed && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">{item.allowedRole}</div>
                </button>
              );
            })}
          </div>

          {!isRoleAllowed && (
            <div className="px-3 py-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
              {persona.fullName} ({persona.certAttribute}) is restricted from running{' '}
              <strong>{form.fn}</strong>. Running this test will demonstrate an access-denied rejection.
            </div>
          )}

          {form.fn === 'CreateAsset' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="flow-lot-id" className="block text-xs font-medium text-slate-700 mb-1">Lot ID</label>
                  <input
                    id="flow-lot-id"
                    required
                    value={form.assetId}
                    onChange={(e) => setForm((prev) => ({ ...prev, assetId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="flow-batch" className="block text-xs font-medium text-slate-700 mb-1">Batch</label>
                  <input
                    id="flow-batch"
                    value={form.batchNumber}
                    onChange={(e) => setForm((prev) => ({ ...prev, batchNumber: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="flow-product-name" className="block text-xs font-medium text-slate-700 mb-1">Product Name</label>
                <input
                  id="flow-product-name"
                  required
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="flow-quantity" className="block text-xs font-medium text-slate-700 mb-1">Qty</label>
                  <input
                    id="flow-quantity"
                    type="number"
                    min={1}
                    required
                    value={form.quantity}
                    onChange={(e) => setForm((prev) => ({ ...prev, quantity: Number(e.target.value) }))}
                    className="w-full px-2.5 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="flow-min-temp" className="block text-xs font-medium text-slate-700 mb-1">Min °C</label>
                  <input
                    id="flow-min-temp"
                    type="number"
                    step="0.1"
                    required
                    value={form.minTempC}
                    onChange={(e) => setForm((prev) => ({ ...prev, minTempC: Number(e.target.value) }))}
                    className="w-full px-2.5 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="flow-max-temp" className="block text-xs font-medium text-slate-700 mb-1">Max °C</label>
                  <input
                    id="flow-max-temp"
                    type="number"
                    step="0.1"
                    required
                    value={form.maxTempC}
                    onChange={(e) => setForm((prev) => ({ ...prev, maxTempC: Number(e.target.value) }))}
                    className="w-full px-2.5 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              {form.minTempC >= form.maxTempC && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  Safe minimum temperature must be lower than safe maximum temperature.
                </p>
              )}
            </div>
          ) : (
            <div>
              <label htmlFor="flow-shipment" className="block text-xs font-medium text-slate-700 mb-1">Shipment Lot</label>
              <select
                id="flow-shipment"
                value={form.assetId}
                onChange={(e) => handleAssetSelect(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
              >
                {visibleAssets.map((asset) => (
                  <option key={asset.assetId} value={asset.assetId}>
                    {asset.name} ({asset.assetId} · {asset.status})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                Only lots visible to {persona.orgShortName} are listed. Pick another action to test a different target.
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="flow-location" className="block text-xs font-medium text-slate-700 mb-1">
                Location{form.fn === 'RecallAsset' ? ' (optional)' : ''}
              </label>
              <input
                id="flow-location"
                required={form.fn !== 'RecallAsset'}
                value={form.location}
                onChange={(e) => setForm((prev) => ({ ...prev, location: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="flow-temp" className="block text-xs font-medium text-slate-700 mb-1">
                {form.fn === 'RecallAsset' ? 'Last Recorded Temp (°C)' : 'Temperature (°C)'}
              </label>
              <input
                id="flow-temp"
                type="number"
                step="0.1"
                required={form.fn !== 'RecallAsset'}
                disabled={form.fn === 'RecallAsset'}
                value={form.temperatureC}
                onChange={(e) => setForm((prev) => ({ ...prev, temperatureC: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          {form.fn === 'RecallAsset' && (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 leading-relaxed">
              A recall preserves the current custodian and last recorded temperature. Leave location blank to keep the current location, or enter a new location to update it.
            </p>
          )}

          <div>
            <label htmlFor="flow-note" className="block text-xs font-medium text-slate-700 mb-1">Note</label>
            <input
              id="flow-note"
              value={form.note}
              onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="pt-1 flex items-center gap-2">
            <button
              type="submit"
              disabled={running}
              className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white rounded-md cursor-pointer disabled:opacity-60 ${
                isRoleAllowed ? 'bg-blue-700 hover:bg-blue-800' : 'bg-red-700 hover:bg-red-800'
              }`}
            >
              <Play className="w-4 h-4" />
              {running ? 'Running…' : isRoleAllowed ? 'Run Transaction' : 'Test Denied Request'}
            </button>
            {form.fn === 'CreateAsset' && (
              <button
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, assetId: makeLotId() }))}
                aria-label="Generate new lot ID"
                title="Generate new lot ID"
                className="p-2.5 text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>

        {/* Results Panel */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Approval Pipeline Result</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every request must pass certificate role check + organization endorsements before updating the ledger.
              </p>
            </div>
            {revealedStage >= 4 &&
              lastSimulation?.committedBlockNumber !== null &&
              lastSimulation?.committedBlockNumber !== undefined && (
                <button
                  onClick={() => onOpenBlock(lastSimulation.committedBlockNumber!)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-md hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                >
                  View Record #{lastSimulation.committedBlockNumber}
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
          </div>

          {!lastSimulation ? (
            <div className="px-6 py-20 text-center">
              <p className="text-sm font-medium text-slate-900">No test run yet</p>
              <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
                Pick an allowed or restricted action on the left to watch Hyperledger Fabric
                enforce certificate roles and record approved updates.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                {stages.map((stage) => {
                  const visible = revealedStage >= stage.index;
                  const stateOk = visible && stage.ok;
                  return (
                    <div key={stage.title} className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">{stage.title}</span>
                        {visible ? (
                          stateOk ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-label="Passed" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-label="Failed" />
                          )
                        ) : (
                          <span className="text-xs text-slate-400">…</span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">{stage.subtitle}</p>
                      <p className={`mt-2 text-xs leading-relaxed ${!visible ? 'text-slate-400' : stateOk ? 'text-slate-700' : 'text-red-700'}`}>
                        {visible ? stage.detail : 'Waiting…'}
                      </p>
                    </div>
                  );
                })}
              </div>

              {revealedStage >= 4 ? (
                <>
                  <div
                    className={`px-5 py-3.5 text-sm ${
                      lastSimulation.tx.validationCode === 'VALID'
                        ? 'bg-emerald-50 text-emerald-900'
                        : 'bg-red-50 text-red-900'
                    }`}
                  >
                    <div className="font-semibold">{lastSimulation.tx.humanSummary}</div>
                    <div className="text-xs mt-0.5 opacity-90">{lastSimulation.tx.validationMessage}</div>
                  </div>

                  <div className="px-5 py-4">
                    <h3 className="text-xs font-semibold text-slate-900 mb-3">
                      Organization Sign-Offs
                    </h3>
                    <div className="divide-y divide-slate-100 text-xs">
                      {lastSimulation.tx.endorsements.map((end) => (
                        <div key={end.mspId} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-medium text-slate-900">{end.mspId}</span>
                            <span className="text-slate-500"> · {end.reason}</span>
                          </div>
                          <span className={`font-semibold ${end.approved ? 'text-emerald-700' : 'text-red-700'}`}>
                            {end.approved ? 'Approved' : 'Rejected'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="px-5 py-4 text-xs text-slate-500">
                  Running peer endorsement and ordering checks…
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
