import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { BlockVerificationResult, FabricBlock } from '../types/fabric';
import { formatTimestamp, shortHash } from '../lib/crypto';
import { getOrg } from '../lib/fabricEngine';

interface LedgerExplorerViewProps {
  blocks: FabricBlock[];
  verification: BlockVerificationResult[];
  selectedBlockNumber: number | null;
  canTamperTest: boolean;
  onSelectBlock: (blockNumber: number) => void;
  onVerifyChain: () => Promise<void>;
  onTamperBlock: (blockNumber: number) => void;
  onResetLedger: () => Promise<void>;
}

export const LedgerExplorerView: React.FC<LedgerExplorerViewProps> = ({
  blocks,
  verification,
  selectedBlockNumber,
  canTamperTest,
  onSelectBlock,
  onVerifyChain,
  onTamperBlock,
  onResetLedger,
}) => {
  const [verifying, setVerifying] = useState(false);
  const [showCryptoProof, setShowCryptoProof] = useState(false);

  useEffect(() => {
    if (selectedBlockNumber === null && blocks.length > 0) {
      onSelectBlock(blocks[blocks.length - 1].blockNumber);
    }
  }, [blocks, onSelectBlock, selectedBlockNumber]);

  const activeBlock =
    blocks.find((b) => b.blockNumber === selectedBlockNumber) ?? blocks[blocks.length - 1];
  const activeCheck = verification.find((v) => v.blockNumber === activeBlock?.blockNumber);
  const verificationComplete =
    blocks.length > 0 && verification.length === blocks.length;
  const allValid = verificationComplete && verification.every((v) => v.isValid);
  const tamperedCount = verification.filter((v) => !v.isValid).length;

  const handleVerify = async () => {
    setVerifying(true);
    try {
      await onVerifyChain();
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Integrity Banner */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {allValid ? (
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          )}
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {allValid
                ? `Audit history verified across all ${blocks.length} sealed records`
                : tamperedCount > 0
                ? `Tampering detected in ${tamperedCount} record${tamperedCount === 1 ? '' : 's'}`
                : 'Ledger verification incomplete'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {allValid
                ? 'Every shipment event below is shown in plain English. Expand cryptographic proof anytime to inspect the underlying hashes.'
                : tamperedCount > 0
                ? 'A past transaction or block header changed after sealing, breaking the hash chain. Descendant blocks are invalidated too.'
                : 'Run Verify Integrity to recompute each block hash before trusting this ledger view.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleVerify}
            disabled={verifying}
            aria-busy={verifying}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
            {verifying ? 'Verifying…' : 'Verify Integrity'}
          </button>
          {!allValid && (
            <button
              onClick={onResetLedger}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Reset Demo Ledger
            </button>
          )}
        </div>
      </div>

      {/* Business-Readable Event Log + Block Detail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">
              Sealed Audit Batches ({blocks.length})
            </h3>
            <span className="text-xs text-slate-500">Newest first</span>
          </div>

          <div className="divide-y divide-slate-200">
            {[...blocks].reverse().map((block) => {
              const check = verification.find((v) => v.blockNumber === block.blockNumber);
              const isValid = check?.isValid === true;
              const isSelected = activeBlock?.blockNumber === block.blockNumber;
              const headline = block.transactions[0]?.humanSummary ?? 'Channel configuration update';
              return (
                <button
                  key={block.blockNumber}
                  onClick={() => onSelectBlock(block.blockNumber)}
                  className={`w-full text-left px-5 py-4 transition-colors cursor-pointer ${
                    isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 tabular-nums">
                      Record #{block.blockNumber}
                      {block.blockNumber === 0 ? ' (Network Setup)' : ''}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        isValid ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {isValid ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verified
                        </>
                      ) : check ? (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Altered
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Unverified
                        </>
                      )}
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm text-slate-800 line-clamp-2">{headline}</p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {block.txCount} event{block.txCount === 1 ? '' : 's'} · {formatTimestamp(block.timestamp)}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Record Human Summary + Collapsible Proof */}
        {activeBlock && (
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 tabular-nums">
                  Record #{activeBlock.blockNumber} — Business Events
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Sealed {formatTimestamp(activeBlock.timestamp)} · {activeBlock.txCount} approved action{activeBlock.txCount === 1 ? '' : 's'}
                </p>
              </div>
              {canTamperTest && activeBlock.blockNumber > 0 && !activeBlock.tampered && (
                <button
                  onClick={() => onTamperBlock(activeBlock.blockNumber)}
                  className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 cursor-pointer whitespace-nowrap"
                >
                  Test Tamper Detection
                </button>
              )}
            </div>

            {/* Meaningful Human-Readable Events List */}
            <div className="divide-y divide-slate-100">
              {activeBlock.transactions.map((tx) => (
                <div key={tx.txId} className="px-5 py-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{tx.humanSummary}</span>
                    <span className="text-xs font-medium text-emerald-700">
                      {tx.endorsements.filter((e) => e.approved).length} orgs signed
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>By {tx.invokerName} ({getOrg(tx.invokerMsp).shortName})</span>
                    <span aria-hidden="true">·</span>
                    <span>Action: {tx.fn}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatTimestamp(tx.timestamp)}</span>
                  </div>

                  <div className="text-xs text-slate-600">
                    Approved by:{' '}
                    {tx.endorsements
                      .filter((e) => e.approved)
                      .map((e) => getOrg(e.mspId).shortName)
                      .join(', ')}
                  </div>
                </div>
              ))}
            </div>

            {/* Collapsible Cryptographic Proof (so hashes don't overwhelm the main view) */}
            <div className="border-t border-slate-200 bg-slate-50/60">
              <button
                onClick={() => setShowCryptoProof((prev) => !prev)}
                aria-expanded={showCryptoProof}
                aria-controls="crypto-proof-panel"
                className="w-full px-5 py-3 flex items-center justify-between text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <span>
                  Cryptographic proof &amp; raw JSON (SHA-256 hash: {shortHash(activeBlock.blockHash, 8, 6)})
                </span>
                {showCryptoProof ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {showCryptoProof && (
                <div id="crypto-proof-panel" className="px-5 pb-5 pt-2 space-y-3 text-xs border-t border-slate-200 bg-white">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium text-slate-600">Previous Record Hash</span>
                      <span className={activeCheck?.previousHashMatches ? 'text-emerald-700' : 'text-red-700'}>
                        {activeCheck?.previousHashMatches ? 'Matches parent' : 'Broken link'}
                      </span>
                    </div>
                    <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded font-mono text-[11px] text-slate-800 break-all">
                      {activeBlock.previousHash}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium text-slate-600">Payload Data Hash</span>
                      <span className={activeCheck?.dataHashMatches ? 'text-emerald-700' : 'text-red-700'}>
                        {activeCheck?.dataHashMatches ? 'Matches contents' : 'Altered!'}
                      </span>
                    </div>
                    <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded font-mono text-[11px] text-slate-800 break-all">
                      {activeBlock.dataHash}
                    </div>
                  </div>
                  <pre className="p-4 bg-slate-950 text-slate-100 rounded-md overflow-x-auto text-[11px] font-mono leading-relaxed max-h-72">
                    {JSON.stringify(activeBlock.transactions, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
