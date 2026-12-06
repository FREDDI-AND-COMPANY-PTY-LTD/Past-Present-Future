import React, { useState, useEffect, useMemo } from 'react';
import { Search, Download, Upload, Cloud, Loader2, Check, ChevronDown, ChevronUp, Database } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import Layout from '@/components/Layout';
import DataOwnershipPanel from '@/components/DataOwnershipPanel';

const SECTIONS = [
  { key: 'ancestors', label: 'Ancestors' },
  { key: 'content_items', label: 'Content Items' },
  { key: 'sources', label: 'Sources' },
  { key: 'comments', label: 'Comments' },
  { key: 'conflict_flags', label: 'Conflict Flags' },
  { key: 'branches', label: 'Branches' },
  { key: 'migration', label: 'Migration Waypoints' },
  { key: 'activity', label: 'Activity Log' },
];

export default function ArchiveDataset() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeSection, setActiveSection] = useState('ancestors');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [backingUp, setBackingUp] = useState(false);
  const [backupResult, setBackupResult] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadingGed, setDownloadingGed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [fixityResult, setFixityResult] = useState(null);
  const [sealingAudit, setSealingAudit] = useState(false);
  const [auditResult, setAuditResult] = useState(null);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await base44.functions.invoke('exportArchiveDataset', {});
      setData(res.data);
    } catch (e) {
      setError(e.response?.data?.error || e.message || 'Failed to load dataset');
    }
    setLoading(false);
  };

  useEffect(() => { fetchData(); }, []);

  const currentRows = useMemo(() => {
    if (!data?.dataset?.[activeSection]) return [];
    let rows = data.dataset[activeSection];
    if (search.trim()) {
      const q = search.toLowerCase();
      rows = rows.filter(r => JSON.stringify(r).toLowerCase().includes(q));
    }
    if (sortKey) {
      rows = [...rows].sort((a, b) => {
        const av = (a[sortKey] ?? '').toString().toLowerCase();
        const bv = (b[sortKey] ?? '').toString().toLowerCase();
        if (av < bv) return sortDir === 'asc' ? -1 : 1;
        if (av > bv) return sortDir === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return rows;
  }, [data, activeSection, search, sortKey, sortDir]);

  const headers = currentRows.length > 0 ? Object.keys(currentRows[0]) : [];

  const handleSort = (h) => {
    if (sortKey === h) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(h);
      setSortDir('asc');
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await base44.functions.invoke('exportArchiveDataset', { download: true });
      const blob = new Blob([res.data], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data?.file_name || 'Freddi_Archive_Dataset.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError('Download failed: ' + (e.message || ''));
    }
    setDownloading(false);
  };

  const handleDownloadGedcom = async () => {
    setDownloadingGed(true);
    try {
      const res = await base44.functions.invoke('exportGedcom', { download: true });
      const blob = new Blob([res.data], { type: 'text/vnd.familysearch.gedcom' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Freddi_Archive_${new Date().toISOString().slice(0, 10)}.ged`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError('GEDCOM export failed: ' + (e.message || ''));
    }
    setDownloadingGed(false);
  };

  const handleImportGedcom = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    setImportResult(null);
    try {
      const textContent = await file.text();
      const res = await base44.functions.invoke('importGedcom', { gedcom_text: textContent });
      setImportResult(res.data);
    } catch (err) {
      setImportResult({ error: err.message || 'Import failed' });
    }
    setImporting(false);
  };

  const handleSealAudit = async () => {
    setSealingAudit(true);
    setAuditResult(null);
    try {
      const res = await base44.functions.invoke('sealAuditLog', {});
      setAuditResult(res.data);
    } catch (e) {
      setAuditResult({ error: e.message || 'Audit check failed' });
    }
    setSealingAudit(false);
  };

  const handleVerifyFixity = async () => {
    setVerifying(true);
    setFixityResult(null);
    try {
      const res = await base44.functions.invoke('verifyFixity', {});
      setFixityResult(res.data);
    } catch (e) {
      setFixityResult({ error: e.message || 'Fixity check failed' });
    }
    setVerifying(false);
  };

  const handleBackup = async () => {
    setBackingUp(true);
    setBackupResult(null);
    try {
      const res = await base44.functions.invoke('exportArchiveDataset', { backup_to_drive: true });
      setBackupResult(res.data?.backup_result);
    } catch (e) {
      setBackupResult({ status: 'error', details: e.message || 'Backup failed' });
    }
    setBackingUp(false);
  };

  return (
    <Layout>
      <div className="px-6 lg:px-12 py-12 max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-4">
          <div>
            <h1 className="font-display text-4xl text-parchment mb-2 flex items-center gap-3">
              <Database size={32} className="text-gold" /> Family Archive Dataset
            </h1>
            <p className="text-parchment/50 text-sm">A searchable collation of every data point entered into the archive.</p>
          </div>
          <div className="flex gap-3">
            <button
              onClick={handleDownload}
              disabled={downloading || !data}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)] transition-colors disabled:opacity-50"
            >
              {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              Download CSV
            </button>
            <button
              onClick={handleDownloadGedcom}
              disabled={downloadingGed}
              title="Export the family tree as a standard GEDCOM file for Ancestry, MyHeritage, FamilySearch or desktop genealogy software"
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)] transition-colors disabled:opacity-50"
            >
              {downloadingGed ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              Download GEDCOM
            </button>
            <label
              title="Import a GEDCOM (.ged) file exported from Ancestry, MyHeritage, FamilySearch or desktop genealogy software. Imported people are staged for review."
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <input type="file" accept=".ged,.gedcom" className="hidden" onChange={handleImportGedcom} disabled={importing} />
              {importing ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
              Import GEDCOM
            </label>
            <button
              onClick={handleVerifyFixity}
              disabled={verifying}
              title="Verify archival integrity — re-check every file against its stored SHA-256 checksum to detect bit-rot or tampering."
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)] transition-colors disabled:opacity-50"
            >
              {verifying ? <Loader2 size={16} className="animate-spin" /> : <Database size={16} />}
              Verify Integrity
            </button>
            <button
              onClick={handleSealAudit}
              disabled={sealingAudit}
              title="Seal & verify the audit trail — confirms the activity log hasn't been altered, reordered or deleted (tamper-evident hash chain)."
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)] transition-colors disabled:opacity-50"
            >
              {sealingAudit ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              Verify Audit Trail
            </button>
            <button
              onClick={handleBackup}
              disabled={backingUp || !data}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal font-semibold text-sm hover:opacity-90 transition-opacity disabled:opacity-50 gold-glow"
            >
              {backingUp ? <Loader2 size={16} className="animate-spin" /> : <Cloud size={16} />}
              Backup to Drive
            </button>
          </div>
        </div>

        <DataOwnershipPanel />

        {fixityResult && (
          <div className={`aged-card rounded-xl p-4 mb-6 flex items-center gap-3 ${fixityResult.error || fixityResult.counts?.mismatch ? 'border-red-500/30' : 'border-[rgba(201,145,58,0.4)]'}`}>
            {fixityResult.error ? (
              <p className="text-sm text-red-400">Integrity check failed: {fixityResult.error}</p>
            ) : (
              <>
                <Database size={20} className={fixityResult.counts?.mismatch ? 'text-red-400' : 'text-gold'} />
                <div>
                  <p className="text-sm text-parchment">
                    {fixityResult.counts?.mismatch
                      ? `⚠ ${fixityResult.counts.mismatch} file(s) failed integrity — changed since baseline.`
                      : `Integrity verified — ${fixityResult.counts?.verified || 0} file(s) match their checksum.`}
                  </p>
                  <p className="text-xs text-parchment/40">
                    Checked {fixityResult.counts?.checked || 0} · baselined {fixityResult.counts?.baselined || 0} · mismatch {fixityResult.counts?.mismatch || 0} · missing {fixityResult.counts?.missing || 0}
                  </p>
                </div>
              </>
            )}
          </div>
        )}

        {importResult && (
          <div className={`aged-card rounded-xl p-4 mb-6 flex items-center gap-3 ${importResult.error ? 'border-red-500/30' : 'border-[rgba(201,145,58,0.4)]'}`}>
            {importResult.error ? (
              <p className="text-sm text-red-400">GEDCOM import failed: {importResult.error}</p>
            ) : (
              <>
                <Check size={20} className="text-gold" />
                <div>
                  <p className="text-sm text-parchment">{importResult.message}</p>
                  <p className="text-xs text-parchment/40">
                    Parsed {importResult.counts?.individuals_parsed} people, {importResult.counts?.families_parsed} families · {importResult.counts?.relationships_linked} relationships linked. Review the staged records in the Review queue.
                  </p>
                </div>
              </>
            )}
          </div>
        )}

        {auditResult && (
          <div className={`aged-card rounded-xl p-4 mb-6 flex items-center gap-3 ${auditResult.error || auditResult.status === 'broken' ? 'border-red-500/30' : 'border-[rgba(201,145,58,0.4)]'}`}>
            {auditResult.error ? (
              <p className="text-sm text-red-400">Audit check failed: {auditResult.error}</p>
            ) : (
              <>
                <Check size={20} className={auditResult.status === 'broken' ? 'text-red-400' : 'text-gold'} />
                <div>
                  <p className="text-sm text-parchment">{auditResult.message}</p>
                  <p className="text-xs text-parchment/40">{auditResult.total} entries · {auditResult.verified} verified · {auditResult.sealed} newly sealed · {auditResult.breaks?.length || 0} break(s)</p>
                </div>
              </>
            )}
          </div>
        )}

        {backupResult && (
          <div className={`aged-card rounded-xl p-4 mb-6 flex items-center gap-3 ${backupResult.status === 'success' ? 'border-[rgba(201,145,58,0.4)]' : 'border-red-500/30'}`}>
            {backupResult.status === 'success' ? (
              <>
                <Check size={20} className="text-gold" />
                <div>
                  <p className="text-sm text-parchment">Dataset backed up to Google Drive.</p>
                  <p className="text-xs text-parchment/40">File ID: {backupResult.drive_file_id}</p>
                </div>
              </>
            ) : (
              <p className="text-sm text-red-400">Backup failed: {JSON.stringify(backupResult.details)}</p>
            )}
          </div>
        )}

        {loading ? (
          <div className="aged-card rounded-xl h-96 animate-pulse" />
        ) : error ? (
          <div className="aged-card rounded-xl p-8 text-center">
            <p className="text-red-400 text-sm mb-4">{error}</p>
            <button onClick={fetchData} className="text-gold text-sm hover:text-amber-light">Try again</button>
          </div>
        ) : data ? (
          <>
            {/* Summary stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 mb-8">
              {SECTIONS.map(sec => (
                <button
                  key={sec.key}
                  onClick={() => { setActiveSection(sec.key); setSearch(''); setSortKey(null); }}
                  className={`aged-card rounded-xl p-4 text-center transition-all ${activeSection === sec.key ? 'border-[rgba(201,145,58,0.4)] bg-[rgba(201,145,58,0.06)]' : 'hover:border-[rgba(201,145,58,0.25)]'}`}
                >
                  <p className="font-display text-2xl text-gold">{data.counts?.[sec.key] ?? 0}</p>
                  <p className="text-xs text-parchment/50 mt-1">{sec.label}</p>
                </button>
              ))}
            </div>

            {/* Search */}
            <div className="aged-card rounded-xl p-4 mb-6">
              <div className="flex items-center gap-3">
                <Search size={18} className="text-gold/60" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder={`Search within ${SECTIONS.find(s => s.key === activeSection)?.label}...`}
                  className="flex-1 bg-transparent text-parchment text-sm focus:outline-none placeholder:text-parchment/30"
                />
                <span className="text-xs text-parchment/40">{currentRows.length} record{currentRows.length !== 1 ? 's' : ''}</span>
              </div>
            </div>

            {/* Table */}
            {currentRows.length > 0 ? (
              <div className="aged-card rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[rgba(201,145,58,0.15)] bg-[rgba(201,145,58,0.04)]">
                        {headers.map(h => (
                          <th
                            key={h}
                            onClick={() => handleSort(h)}
                            className="px-4 py-3 text-left text-xs uppercase tracking-wider text-amber-light/70 cursor-pointer hover:text-gold whitespace-nowrap select-none"
                          >
                            <span className="flex items-center gap-1">
                              {h.replace(/_/g, ' ')}
                              {sortKey === h && (sortDir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
                            </span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {currentRows.map((row, idx) => (
                        <tr key={idx} className="border-b border-[rgba(201,145,58,0.06)] hover:bg-[rgba(201,145,58,0.03)] transition-colors">
                          {headers.map(h => (
                            <td key={h} className="px-4 py-3 text-parchment/70 whitespace-nowrap max-w-xs truncate" title={String(row[h] ?? '')}>
                              {String(row[h] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="aged-card rounded-xl p-12 text-center">
                <p className="text-parchment/50 text-sm">No records found{search ? ' matching your search' : ' in this section'}.</p>
              </div>
            )}
          </>
        ) : null}
      </div>
    </Layout>
  );
}