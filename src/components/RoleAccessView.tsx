import React from 'react';
import { Check, Minus, Shield, UserCheck } from 'lucide-react';
import { UserRole } from '../types/fabric';
import { PERMISSION_CATALOG, ROLE_PERSONAS } from '../lib/fabricEngine';

interface RoleAccessViewProps {
  activeRole: UserRole;
  onSwitchRole: (role: UserRole) => void;
}

export const RoleAccessView: React.FC<RoleAccessViewProps> = ({
  activeRole,
  onSwitchRole,
}) => {
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-start gap-3">
          <Shield className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              How Role-Based Access Control Works Here
            </h2>
            <p className="mt-1 text-sm text-slate-600 max-w-3xl">
              Every user belongs to a specific organization and carries a signed role attribute in
              their X.509 certificate (for example <span className="font-mono text-xs text-slate-800">role=logistics</span>).
              Both this app and the exported Java chaincode enforce these permissions—so a Logistics
              user cannot create or recall lots, a Retailer cannot edit transit logs, and the Auditor
              has full read-only oversight without any write privileges.
            </p>
          </div>
        </div>
      </div>

      {/* Role Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {ROLE_PERSONAS.map((persona) => {
          const isCurrent = persona.id === activeRole;
          return (
            <div
              key={persona.id}
              className={`bg-white border rounded-lg p-5 flex flex-col justify-between gap-4 ${
                isCurrent ? 'border-blue-600' : 'border-slate-200'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">
                    {persona.orgShortName}
                  </span>
                  {isCurrent && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
                      <UserCheck className="w-3.5 h-3.5" />
                      Signed in
                    </span>
                  )}
                </div>
                <h3 className="mt-1 text-base font-semibold text-slate-900">
                  {persona.fullName}
                </h3>
                <p className="text-xs text-slate-600">{persona.title}</p>
                <p className="mt-2 font-mono text-[11px] text-slate-500">
                  {persona.mspId} · {persona.certAttribute}
                </p>
                <p className="mt-3 text-xs text-slate-700 leading-relaxed">
                  {persona.accessSummary}
                </p>
              </div>

              <button
                onClick={() => onSwitchRole(persona.id)}
                disabled={isCurrent}
                className={`w-full px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer disabled:cursor-default ${
                  isCurrent
                    ? 'bg-blue-50 text-blue-800 border border-blue-200'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {isCurrent ? 'Active Account' : `Sign in as ${persona.fullName.split(' ')[0]}`}
              </button>
            </div>
          );
        })}
      </div>

      {/* Permissions Matrix */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Permissions Matrix</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Enforced in the live UI tabs, shipment action buttons, and exported Java chaincode.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                <th className="py-3 pl-5 pr-3">Capability</th>
                {ROLE_PERSONAS.map((p) => (
                  <th
                    key={p.id}
                    className={`py-3 px-3 text-center whitespace-nowrap ${
                      p.id === activeRole ? 'text-blue-700 font-semibold' : ''
                    }`}
                  >
                    {p.orgShortName}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PERMISSION_CATALOG.map((perm) => (
                <tr key={perm.key} className="hover:bg-slate-50/60">
                  <td className="py-3 pl-5 pr-3">
                    <div className="text-sm font-medium text-slate-900">{perm.label}</div>
                    <div className="text-xs text-slate-500">{perm.detail}</div>
                  </td>
                  {ROLE_PERSONAS.map((persona) => {
                    const allowed = persona.permissions.includes(perm.key);
                    return (
                      <td key={persona.id} className="py-3 px-3 text-center align-middle">
                        {allowed ? (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-50 text-emerald-700" title="Allowed">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 text-slate-400" title="Restricted">
                            <Minus className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
