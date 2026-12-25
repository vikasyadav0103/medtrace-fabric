import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  ChaincodeFunction,
  SimulationOutcome,
  SupplyChainAsset,
  TransactionDraft,
  UserRole,
} from '../types/fabric';
import { getPersona } from '../lib/fabricEngine';
import { ShipmentActionType } from './WorldStateView';

interface AssetActionModalProps {
  mode: ShipmentActionType | null;
  targetAsset: SupplyChainAsset | null;
  activeRole: UserRole;
  onClose: () => void;
  onSubmit: (draft: TransactionDraft) => Promise<SimulationOutcome>;
}

const MODE_CONFIG: Record<
  ShipmentActionType,
  { title: string; fn: ChaincodeFunction; submitLabel: string; danger?: boolean }
> = {
  create: { title: 'Register New Product Lot', fn: 'CreateAsset', submitLabel: 'Create Lot' },
  dispatch: { title: 'Dispatch to Carrier', fn: 'DispatchToCarrier', submitLabel: 'Confirm Dispatch' },
  checkpoint: { title: 'Log Cold-Chain Checkpoint', fn: 'LogCheckpoint', submitLabel: 'Save Checkpoint' },
  deliver: { title: 'Confirm Retail Delivery', fn: 'ConfirmDelivery', submitLabel: 'Mark Delivered' },
  excursion: { title: 'Flag Temperature / Damage Issue', fn: 'FlagExcursion', submitLabel: 'Raise Alert', danger: true },
  recall: { title: 'Issue Mandatory Batch Recall', fn: 'RecallAsset', submitLabel: 'Confirm Recall', danger: true },
};

export const AssetActionModal: React.FC<AssetActionModalProps> = ({
  mode,
  targetAsset,
  activeRole,
  onClose,
  onSubmit,
}) => {
  const persona = getPersona(activeRole);
  const [assetId, setAssetId] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Cold-Chain Biologics');
  const [batchNumber, setBatchNumber] = useState('');
  const [quantity, setQuantity] = useState(1000);
  const [unit, setUnit] = useState('vials');
  const [location, setLocation] = useState('');
  const [temperatureC, setTemperatureC] = useState(4.0);
  const [minTempC, setMinTempC] = useState(2.0);
  const [maxTempC, setMaxTempC] = useState(8.0);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    setError(null);
    if (mode === 'create') {
      setAssetId(`LOT-2026-${String(Math.floor(200 + Math.random() * 799))}`);
      setName('Cold-Chain Biologic Vial Pack');
      setCategory('Cold-Chain Biologics');
      setBatchNumber(`BN-${Math.floor(1000 + Math.random() * 8999)}-CH`);
      setQuantity(1200);
      setUnit('vials');
      setLocation('Basel Plant A');
      setTemperatureC(3.8);
      setMinTempC(2.0);
      setMaxTempC(8.0);
      setNote('QA released and staged for carrier pickup.');
    } else if (targetAsset) {
      setAssetId(targetAsset.assetId);
      setName(targetAsset.name);
      setCategory(targetAsset.category);
      setBatchNumber(targetAsset.batchNumber);
      setQuantity(targetAsset.quantity);
      setUnit(targetAsset.unit);
      setMinTempC(targetAsset.minTempC);
      setMaxTempC(targetAsset.maxTempC);

      if (mode === 'dispatch') {
        setLocation('Basel Loading Dock 2');
        setTemperatureC(targetAsset.temperatureC);
        setNote('Handed over to Meridian Cold Freight sealed trailer.');
      } else if (mode === 'checkpoint') {
        setLocation('Rotterdam Hub 4');
        setTemperatureC(targetAsset.temperatureC);
        setNote('Reefer unit inspected; seals intact.');
      } else if (mode === 'deliver') {
        setLocation('Zurich Central Depot');
        setTemperatureC(targetAsset.temperatureC);
        setNote('Receiving inspection completed and accepted.');
      } else if (mode === 'excursion') {
        setLocation(targetAsset.location);
        setTemperatureC(Number((targetAsset.maxTempC + 2.2).toFixed(1)));
        setNote('Temperature spike recorded during handling.');
      } else {
        setLocation(targetAsset.location);
        setTemperatureC(targetAsset.temperatureC);
        setNote('Quarantined pending QA compliance review.');
      }
    }
  }, [mode, targetAsset]);

  // Switching accounts while a write dialog is open would sign the pending action with
  // a different persona, so close the dialog and let the user start again deliberately.
  useEffect(() => {
    if (mode) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to role changes, not modal opens
  }, [activeRole]);

  useEffect(() => {
    if (!mode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, onClose]);

  if (!mode) return null;
  const meta = MODE_CONFIG[mode];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const outcome = await onSubmit({
        fn: meta.fn,
        assetId,
        name,
        category,
        batchNumber,
        quantity,
        unit,
        location,
        temperatureC,
        minTempC,
        maxTempC,
        note,
      });
      if (outcome.ok) {
        onClose();
      } else {
        setError(outcome.message);
      }
    } catch {
      setError('Unexpected error while simulating the transaction. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="asset-action-title">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg overflow-hidden shadow-lg">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="asset-action-title" className="text-base font-semibold text-slate-900">{meta.title}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Signed by {persona.fullName} ({persona.orgShortName})
              {targetAsset ? ` · ${targetAsset.name}` : ''}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div role="alert" className="px-3 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md leading-relaxed">
              <span className="font-semibold">Transaction rejected:</span> {error}
            </div>
          )}

          {mode === 'create' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lot ID</label>
                  <input
                    required
                    value={assetId}
                    onChange={(e) => setAssetId(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Batch Number</label>
                  <input
                    required
                    value={batchNumber}
                    onChange={(e) => setBatchNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Product Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <input
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Safe Min Temp (°C)</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={minTempC}
                    onChange={(e) => setMinTempC(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Safe Max Temp (°C)</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={maxTempC}
                    onChange={(e) => setMaxTempC(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Facility / Location{mode === 'recall' ? ' (optional)' : ''}
              </label>
              <input
                required={mode !== 'recall'}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {mode === 'recall' ? 'Last Recorded Temp (°C)' : 'Current Temp (°C)'}
              </label>
              <input
                type="number"
                step="0.1"
                required={mode !== 'recall'}
                disabled={mode === 'recall'}
                value={temperatureC}
                onChange={(e) => setTemperatureC(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          {mode === 'recall' && (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 leading-relaxed">
              A recall preserves the current custodian and last recorded temperature. Leave location blank to keep the current location, or enter a new location to update it.
            </p>
          )}

          {mode === 'create' && minTempC >= maxTempC && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              Safe minimum temperature must be lower than safe maximum temperature.
            </p>
          )}

          {mode === 'checkpoint' && (temperatureC < minTempC || temperatureC > maxTempC) && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {temperatureC.toFixed(1)}°C is outside the safe range ({minTempC}–{maxTempC}°C). Saving this checkpoint will automatically flag a cold-chain excursion alert for all organizations.
            </p>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`px-4 py-2 text-sm font-medium text-white rounded-md cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                meta.danger ? 'bg-red-700 hover:bg-red-800' : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              {submitting ? 'Saving…' : meta.submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
