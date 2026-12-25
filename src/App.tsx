import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Blocks,
  Code2,
  GitBranch,
  Lock,
  Menu,
  PackageCheck,
  Plus,
  RotateCcw,
  Shield,
  Users,
  X,
} from 'lucide-react';
import {
  BlockVerificationResult,
  EndorsementPolicyId,
  FabricBlock,
  MspId,
  SimulationOutcome,
  SimulationRun,
  SupplyChainAsset,
  TransactionDraft,
  UserRole,
  WorkspaceTab,
} from './types/fabric';
import {
  ROLE_PERSONAS,
  buildGenesisAndSeedBlocks,
  getInitialAssets,
  getOrg,
  getPersona,
  hasPermission,
  simulateFabricTransaction,
  verifyLedgerIntegrity,
} from './lib/fabricEngine';
import { ShipmentActionType, WorldStateView } from './components/WorldStateView';
import { RoleAccessView } from './components/RoleAccessView';
import { TransactionFlowView } from './components/TransactionFlowView';
import { LedgerExplorerView } from './components/LedgerExplorerView';
import { JavaStarterView } from './components/JavaStarterView';
import { AssetActionModal } from './components/AssetActionModal';
import { parsePersistedLedger } from './lib/storage';

const STORAGE_KEY = 'fabricledger_rbac_v3';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'shipments', label: 'Shipments', description: 'Role-scoped lots', icon: PackageCheck },
  { id: 'access', label: 'Roles & Access', description: 'Who can do what', icon: Users },
  { id: 'audit', label: 'Audit Trail', description: 'Readable history', icon: Blocks },
  { id: 'flow', label: 'Approval Tester', description: 'RBAC & peer check', icon: GitBranch },
  { id: 'java-kit', label: 'Java Starter Kit', description: 'RBAC chaincode', icon: Code2 },
];

interface ToastState {
  message: string;
  tone: 'info' | 'success' | 'error';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('shipments');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeRole, setActiveRole] = useState<UserRole>('manufacturer');
  const [policyId, setPolicyId] = useState<EndorsementPolicyId>('MAJORITY');
  const [peerOnline, setPeerOnline] = useState<Record<MspId, boolean>>({
    ManufacturerMSP: true,
    LogisticsMSP: true,
    RetailerMSP: true,
    AuditorMSP: true,
  });

  const [assets, setAssets] = useState<SupplyChainAsset[]>(() => getInitialAssets());
  const [blocks, setBlocks] = useState<FabricBlock[]>([]);
  const [verification, setVerification] = useState<BlockVerificationResult[]>([]);
  const [lastSimulation, setLastSimulation] = useState<SimulationRun | null>(null);
  const [selectedBlockNumber, setSelectedBlockNumber] = useState<number | null>(null);

  const [modalMode, setModalMode] = useState<ShipmentActionType | null>(null);
  const [modalAsset, setModalAsset] = useState<SupplyChainAsset | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const persona = getPersona(activeRole);

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // If user switches to a role that cannot access the current tab, move them safely to Shipments
  useEffect(() => {
    if (!persona.allowedTabs.includes(activeTab)) {
      setActiveTab('shipments');
    }
  }, [activeRole, activeTab, persona.allowedTabs]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const parsed = parsePersistedLedger(localStorage.getItem(STORAGE_KEY));
        if (parsed) {
          const checks = await verifyLedgerIntegrity(parsed.blocks);
          if (!cancelled) {
            setAssets(parsed.assets);
            setBlocks(parsed.blocks);
            setVerification(checks);
            setActiveRole(parsed.activeRole);
            setPolicyId(parsed.policyId);
            setSelectedBlockNumber(parsed.blocks[parsed.blocks.length - 1].blockNumber);
            setHydrated(true);
          }
          return;
        }
      } catch {
        // Fallback to clean seed
      }

      const seedBlocks = await buildGenesisAndSeedBlocks();
      const checks = await verifyLedgerIntegrity(seedBlocks);
      if (!cancelled) {
        setAssets(getInitialAssets());
        setBlocks(seedBlocks);
        setVerification(checks);
        setSelectedBlockNumber(seedBlocks[seedBlocks.length - 1].blockNumber);
        setHydrated(true);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || blocks.length === 0) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ assets, blocks, activeRole, policyId })
      );
    } catch {
      // Ignore quota errors
    }
  }, [assets, blocks, activeRole, policyId, hydrated]);

  const handleSwitchRole = useCallback(
    (role: UserRole) => {
      const next = getPersona(role);
      setActiveRole(role);
      notify(`Signed in as ${next.fullName} (${next.orgShortName})`, 'info');
    },
    [notify]
  );

  const handleRunSimulation = useCallback(
    async (draft: TransactionDraft): Promise<SimulationOutcome> => {
      const result = await simulateFabricTransaction({
        draft,
        role: activeRole,
        assets,
        blocks,
        peerOnline,
        policyId,
      });
      setLastSimulation(result.simulation);
      setAssets(result.nextAssets);
      setBlocks(result.nextBlocks);
      const checks = await verifyLedgerIntegrity(result.nextBlocks);
      setVerification(checks);

      const committed = result.simulation.committedBlockNumber !== null;
      if (committed) {
        setSelectedBlockNumber(result.simulation.committedBlockNumber!);
        notify(result.simulation.tx.humanSummary, 'success');
        return { ok: true, message: result.simulation.tx.validationMessage };
      }

      notify(result.simulation.tx.validationMessage, 'error');
      return { ok: false, message: result.simulation.tx.validationMessage };
    },
    [activeRole, assets, blocks, peerOnline, policyId, notify]
  );

  const handleVerifyChain = useCallback(async () => {
    const checks = await verifyLedgerIntegrity(blocks);
    setVerification(checks);
    const ok = checks.every((c) => c.isValid);
    notify(
      ok ? `All ${checks.length} audit records verified intact` : 'Tampering detected in audit trail',
      ok ? 'success' : 'error'
    );
  }, [blocks, notify]);

  const handleTamperBlock = useCallback(
    async (blockNumber: number) => {
      const altered = blocks.map((block) => {
        if (block.blockNumber !== blockNumber) return block;
        const firstTx = block.transactions[0];
        if (!firstTx) return block;
        return {
          ...block,
          tampered: true,
          transactions: [
            { ...firstTx, args: [...firstTx.args.slice(0, -1), 'ALTERED_VALUE'] },
            ...block.transactions.slice(1),
          ],
        };
      });
      setBlocks(altered);
      const checks = await verifyLedgerIntegrity(altered);
      setVerification(checks);
      notify(`Record #${blockNumber} altered — verification caught the mismatch`, 'error');
    },
    [blocks, notify]
  );

  const handleResetNetwork = useCallback(async () => {
    const freshAssets = getInitialAssets();
    const freshBlocks = await buildGenesisAndSeedBlocks();
    const checks = await verifyLedgerIntegrity(freshBlocks);
    setAssets(freshAssets);
    setBlocks(freshBlocks);
    setVerification(checks);
    setLastSimulation(null);
    setPeerOnline({
      ManufacturerMSP: true,
      LogisticsMSP: true,
      RetailerMSP: true,
      AuditorMSP: true,
    });
    setSelectedBlockNumber(freshBlocks[freshBlocks.length - 1].blockNumber);
    localStorage.removeItem(STORAGE_KEY);
    notify('Sample cold-chain data restored', 'info');
  }, [notify]);

  const chainValid = useMemo(
    () =>
      blocks.length > 0 &&
      verification.length === blocks.length &&
      verification.every((v) => v.isValid),
    [blocks.length, verification]
  );

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const canCreate = hasPermission(activeRole, 'create_lot');

  return (
    <div className="min-h-screen flex bg-[#f7f8fa] text-slate-900">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
          <button
            onClick={() => {
              setActiveTab('shipments');
              setMobileMenuOpen(false);
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap cursor-pointer"
          >
            FabricLedger
          </button>
          <button
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="p-1.5 text-slate-400 hover:text-slate-700 lg:hidden cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Role-gated Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isAllowed = persona.allowedTabs.includes(item.id);
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (!isAllowed) {
                    notify(
                      `${persona.orgShortName} role cannot access ${item.label}. Switch role to view.`,
                      'error'
                    );
                    return;
                  }
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-left transition-colors ${
                  !isAllowed
                    ? 'text-slate-400 cursor-not-allowed opacity-70'
                    : isActive
                    ? 'bg-blue-50 text-blue-800 cursor-pointer'
                    : 'text-slate-700 hover:bg-slate-100 cursor-pointer'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      !isAllowed ? 'text-slate-300' : isActive ? 'text-blue-700' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className={`text-sm leading-tight whitespace-nowrap ${isActive ? 'font-semibold' : 'font-medium'}`}>
                      {item.label}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {isAllowed ? item.description : 'Restricted for role'}
                    </div>
                  </div>
                </div>
                {!isAllowed && <Lock className="w-3.5 h-3.5 text-slate-300 shrink-0" />}
              </button>
            );
          })}
        </nav>

        {/* User / Role Switcher */}
        <div className="p-4 border-t border-slate-200 space-y-2.5 shrink-0 bg-slate-50/60">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Shield className="w-3.5 h-3.5 text-slate-500" />
            Switch User Role
          </div>
          <div className="space-y-1">
            {ROLE_PERSONAS.map((p) => {
              const selected = activeRole === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => handleSwitchRole(p.id)}
                  aria-pressed={selected}
                  className={`w-full text-left px-2.5 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                    selected
                      ? 'bg-white border-blue-600 text-slate-900 font-medium'
                      : 'bg-transparent border-transparent text-slate-600 hover:bg-white hover:border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">{p.fullName}</span>
                    {selected && <span className="text-[11px] text-blue-700 shrink-0">You</span>}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{p.orgShortName} · {p.title}</div>
                </button>
              );
            })}
          </div>
          <button
            onClick={handleResetNetwork}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 bg-white rounded-md hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Demo Data
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              aria-expanded={mobileMenuOpen}
              className="p-2 -ml-2 text-slate-600 hover:text-slate-900 lg:hidden cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
                Cold-Chain Network
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <h1 className="font-semibold text-slate-900 truncate whitespace-nowrap">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-600 whitespace-nowrap">
              {persona.fullName} · {persona.orgShortName}
            </span>
            {canCreate ? (
              <button
                onClick={() => {
                  setModalAsset(null);
                  setModalMode('create');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                New Lot
              </button>
            ) : (
              <button
                onClick={() => setActiveTab('access')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Lock className="w-3 h-3" />
                {activeRole === 'auditor' ? 'Read-Only' : 'View Access'}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto">
          {!hydrated ? (
            <div className="space-y-4">
              <div className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
              <div className="h-96 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : activeTab === 'shipments' ? (
            <WorldStateView
              assets={assets}
              activeRole={activeRole}
              blockCount={blocks.length}
              chainValid={chainValid}
              onAction={(mode, asset) => {
                setModalAsset(asset);
                setModalMode(mode);
              }}
              onOpenRoleMatrix={() => setActiveTab('access')}
              onJumpToBlock={(blockNum) => {
                if (!hasPermission(activeRole, 'view_audit_trail')) {
                  notify('Switch to Auditor role to inspect full Audit Trail records.', 'info');
                  setActiveTab('access');
                  return;
                }
                setSelectedBlockNumber(blockNum);
                setActiveTab('audit');
              }}
            />
          ) : activeTab === 'access' ? (
            <RoleAccessView
              activeRole={activeRole}
              onSwitchRole={(role) => {
                handleSwitchRole(role);
                setActiveTab('shipments');
              }}
            />
          ) : activeTab === 'flow' ? (
            <TransactionFlowView
              assets={assets}
              activeRole={activeRole}
              peerOnline={peerOnline}
              policyId={policyId}
              lastSimulation={lastSimulation}
              onTogglePeer={(mspId) => {
                setPeerOnline((prev) => {
                  const next = { ...prev, [mspId]: !prev[mspId] };
                  notify(`${getOrg(mspId).shortName} peer is now ${next[mspId] ? 'online' : 'offline'}`, 'info');
                  return next;
                });
              }}
              onChangePolicy={(nextPolicy) => {
                setPolicyId(nextPolicy);
                notify(`Approval rule updated to ${nextPolicy}`, 'info');
              }}
              onSwitchRole={handleSwitchRole}
              onRunSimulation={handleRunSimulation}
              onOpenBlock={(blockNum) => {
                if (!hasPermission(activeRole, 'view_audit_trail')) {
                  notify('Switch to Auditor role to inspect full Audit Trail records.', 'info');
                  setActiveTab('access');
                  return;
                }
                setSelectedBlockNumber(blockNum);
                setActiveTab('audit');
              }}
            />
          ) : activeTab === 'audit' ? (
            <LedgerExplorerView
              blocks={blocks}
              verification={verification}
              selectedBlockNumber={selectedBlockNumber}
              canTamperTest={hasPermission(activeRole, 'tamper_test')}
              onSelectBlock={setSelectedBlockNumber}
              onVerifyChain={handleVerifyChain}
              onTamperBlock={handleTamperBlock}
              onResetLedger={handleResetNetwork}
            />
          ) : (
            <JavaStarterView onNotify={notify} />
          )}
        </main>
      </div>

      <AssetActionModal
        mode={modalMode}
        targetAsset={modalAsset}
        activeRole={activeRole}
        onClose={() => setModalMode(null)}
        onSubmit={handleRunSimulation}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-md border text-xs font-medium shadow-md max-w-sm ${
            toast.tone === 'success'
              ? 'bg-emerald-950 text-emerald-50 border-emerald-800'
              : toast.tone === 'error'
              ? 'bg-red-950 text-red-50 border-red-800'
              : 'bg-slate-900 text-slate-50 border-slate-700'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
