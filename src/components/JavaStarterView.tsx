import React, { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import { AlertCircle, Check, Copy, Download, FileCode2, FolderOpen } from 'lucide-react';
import { JavaProjectConfig } from '../types/fabric';
import { buildJavaStarterFiles } from '../data/javaTemplates';
import {
  isValidChaincodeName,
  isValidChannelName,
  isValidJavaPackage,
  normalizeChaincodeName,
  normalizeChannelName,
  normalizeJavaPackage,
} from '../lib/identifiers';

interface JavaStarterViewProps {
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const DEFAULT_CONFIG: JavaProjectConfig = {
  groupId: 'com.example.fabric',
  packageName: 'com.example.fabric',
  channelName: 'supplychain-channel',
  chaincodeName: 'supplychain-java',
  javaVersion: '17',
};

export const JavaStarterView: React.FC<JavaStarterViewProps> = ({ onNotify }) => {
  const [config, setConfig] = useState<JavaProjectConfig>(DEFAULT_CONFIG);
  const [selectedName, setSelectedName] = useState('SupplyChainContract.java');
  const [copied, setCopied] = useState(false);
  const [zipping, setZipping] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const packageValid = isValidJavaPackage(config.packageName);
  const channelValid = isValidChannelName(config.channelName);
  const chaincodeValid = isValidChaincodeName(config.chaincodeName);

  const issues = useMemo(() => {
    const found: string[] = [];
    if (!packageValid) {
      found.push('Java package must be lower-case dot-separated identifiers (for example com.example.fabric) and cannot use Java keywords or digits first.');
    }
    if (!channelValid) {
      found.push('Channel name must start with a lowercase letter and contain only lowercase letters, digits, dots or hyphens (no trailing dot/hyphen).');
    }
    if (!chaincodeValid) {
      found.push('Chaincode ID must start with a lowercase letter and contain only lowercase letters, digits, hyphens or underscores (no trailing separator).');
    }
    return found;
  }, [packageValid, channelValid, chaincodeValid]);

  // Preview and export always use normalized, Java/Fabric-safe identifiers.
  const normalizedConfig = useMemo<JavaProjectConfig>(() => {
    const packageName = normalizeJavaPackage(config.packageName);
    return {
      packageName,
      groupId: packageName,
      channelName: normalizeChannelName(config.channelName),
      chaincodeName: normalizeChaincodeName(config.chaincodeName),
      javaVersion: config.javaVersion,
    };
  }, [config]);

  const files = useMemo(() => {
    try {
      return buildJavaStarterFiles(normalizedConfig);
    } catch {
      return [];
    }
  }, [normalizedConfig]);

  const canExport = issues.length === 0 && files.length > 0;

  const activeFile = useMemo(() => {
    return (
      files.find((file) => file.name === selectedName) ??
      files.find((file) => file.name === 'SupplyChainContract.java') ??
      files[0] ??
      null
    );
  }, [files, selectedName]);

  useEffect(() => {
    setCopied(false);
  }, [activeFile?.path]);

  const groupedFolders = useMemo(() => {
    const map = new Map<string, typeof files>();
    for (const file of files) {
      const existing = map.get(file.folder) ?? [];
      existing.push(file);
      map.set(file.folder, existing);
    }
    return Array.from(map.entries());
  }, [files]);

  const normalizeInputs = () => {
    setConfig((prev) => {
      const packageName = normalizeJavaPackage(prev.packageName);
      return {
        ...prev,
        packageName,
        groupId: packageName,
        channelName: normalizeChannelName(prev.channelName),
        chaincodeName: normalizeChaincodeName(prev.chaincodeName),
      };
    });
  };

  const handleCopy = async () => {
    if (!activeFile || !canExport) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      onNotify(`Copied ${activeFile.name} to clipboard`, 'success');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1600);
    } catch {
      onNotify('Clipboard access blocked by browser', 'error');
    }
  };

  const handleDownloadSingle = () => {
    if (!activeFile || !canExport) return;
    try {
      const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = activeFile.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify(`Downloaded ${activeFile.name}`, 'success');
    } catch {
      onNotify('Could not download the file', 'error');
    }
  };

  const handleDownloadZip = async () => {
    if (zipping || issues.length > 0 || files.length === 0) {
      if (issues.length > 0) {
        onNotify('Fix the configuration issues before downloading the starter kit.', 'error');
      }
      return;
    }
    setZipping(true);
    let url: string | null = null;
    try {
      const zip = new JSZip();
      const rootFolder = `${normalizedConfig.chaincodeName}-starter`;
      for (const file of files) {
        zip.file(`${rootFolder}/${file.path}`, file.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${rootFolder}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => {
        if (url) URL.revokeObjectURL(url);
      }, 1000);
      url = null;
      onNotify(`Downloaded ${rootFolder}.zip (${files.length} files)`, 'success');
    } catch {
      if (url) URL.revokeObjectURL(url);
      onNotify('Could not build the starter ZIP. Please try again.', 'error');
    } finally {
      setZipping(false);
    }
  };

  const lines = activeFile ? activeFile.content.split('\n') : [];

  return (
    <div className="space-y-6">
      {/* Live Generator Configuration Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
            <div>
              <label htmlFor="java-package-input" className="block text-xs font-medium text-slate-600 mb-1">
                Java Package
              </label>
              <input
                id="java-package-input"
                value={config.packageName}
                aria-invalid={!packageValid}
                onChange={(e) => {
                  const next = e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, '');
                  setConfig((prev) => ({
                    ...prev,
                    packageName: next,
                    groupId: next,
                  }));
                }}
                onBlur={normalizeInputs}
                className={`w-full px-3 py-2 text-xs font-mono bg-slate-50 border rounded-md focus:bg-white focus:outline-none ${
                  packageValid
                    ? 'border-slate-200 focus:border-blue-600'
                    : 'border-red-300 focus:border-red-500'
                }`}
              />
              {!packageValid && (
                <p className="mt-1 text-[11px] text-red-700">
                  Invalid Java package. Example: com.example.fabric
                </p>
              )}
            </div>
            <div>
              <label htmlFor="channel-name-input" className="block text-xs font-medium text-slate-600 mb-1">
                Channel Name
              </label>
              <input
                id="channel-name-input"
                value={config.channelName}
                aria-invalid={!channelValid}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    channelName: e.target.value.toLowerCase().replace(/[^a-z0-9.-]/g, ''),
                  }))
                }
                onBlur={normalizeInputs}
                className={`w-full px-3 py-2 text-xs font-mono bg-slate-50 border rounded-md focus:bg-white focus:outline-none ${
                  channelValid
                    ? 'border-slate-200 focus:border-blue-600'
                    : 'border-red-300 focus:border-red-500'
                }`}
              />
              {!channelValid && (
                <p className="mt-1 text-[11px] text-red-700">
                  Invalid channel name. Example: supplychain-channel
                </p>
              )}
            </div>
            <div>
              <label htmlFor="chaincode-id-input" className="block text-xs font-medium text-slate-600 mb-1">
                Chaincode ID
              </label>
              <input
                id="chaincode-id-input"
                value={config.chaincodeName}
                aria-invalid={!chaincodeValid}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    chaincodeName: e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9_-]/g, ''),
                  }))
                }
                onBlur={normalizeInputs}
                className={`w-full px-3 py-2 text-xs font-mono bg-slate-50 border rounded-md focus:bg-white focus:outline-none ${
                  chaincodeValid
                    ? 'border-slate-200 focus:border-blue-600'
                    : 'border-red-300 focus:border-red-500'
                }`}
              />
              {!chaincodeValid && (
                <p className="mt-1 text-[11px] text-red-700">
                  Invalid chaincode ID. Example: supplychain-java
                </p>
              )}
            </div>
            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1">
                Java LTS Target
              </span>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md" role="group" aria-label="Java LTS target">
                {(['17', '21'] as const).map((ver) => (
                  <button
                    key={ver}
                    type="button"
                    aria-pressed={config.javaVersion === ver}
                    onClick={() => setConfig((prev) => ({ ...prev, javaVersion: ver }))}
                    className={`flex-1 px-3 py-1 text-xs font-medium rounded cursor-pointer transition-colors ${
                      config.javaVersion === ver
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Java {ver}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={zipping || !canExport}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            {zipping ? 'Building ZIP…' : `Download All (${files.length} files)`}
          </button>
        </div>

        {issues.length > 0 && (
          <div
            role="alert"
            className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Fix the generator configuration before exporting.</p>
              <ul className="mt-1 space-y-0.5 list-disc pl-4">
                {issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* File Tree + Code Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Sidebar file explorer */}
        <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/50 p-4 space-y-5">
          {groupedFolders.map(([folder, folderFiles]) => (
            <div key={folder}>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
                <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
                {folder}
              </div>
              <ul className="space-y-1">
                {folderFiles.map((file) => {
                  const isActive = activeFile?.path === file.path;
                  return (
                    <li key={file.path}>
                      <button
                        type="button"
                        onClick={() => setSelectedName(file.name)}
                        aria-current={isActive ? 'true' : undefined}
                        className={`w-full text-left flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-blue-50 text-blue-800 font-medium'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="truncate font-mono">{file.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        {/* Code Viewer Pane */}
        <div className="lg:col-span-9 flex flex-col min-w-0">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-mono font-medium text-slate-900 truncate">
                {activeFile ? activeFile.path : 'No preview available'}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {activeFile ? activeFile.description : 'Fix the configuration issues above to generate the starter files.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!activeFile || !canExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownloadSingle}
                disabled={!activeFile || !canExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Save File
              </button>
            </div>
          </div>

          <div className="bg-slate-950 text-slate-100 overflow-x-auto max-h-[620px]">
            {activeFile ? (
              <pre className="p-4 text-xs font-mono leading-relaxed min-w-max">
                <code>
                  {lines.map((line, index) => (
                    <div key={index} className="flex">
                      <span className="select-none w-10 pr-4 text-right text-slate-600 tabular-nums shrink-0">
                        {index + 1}
                      </span>
                      <span className="whitespace-pre">{line || ' '}</span>
                    </div>
                  ))}
                </code>
              </pre>
            ) : (
              <div className="p-10 text-center text-xs text-slate-400">
                No preview available until the configuration is valid.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
