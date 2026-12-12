import {useState} from 'react';
import {Check, Copy, Download, FileCode2} from 'lucide-react';
import type {PythonServiceFile} from '../types';

interface CodeExplorerViewProps {
  files: PythonServiceFile[];
  activePath: string;
  onSelectPath: (path: string) => void;
  loading: boolean;
  error: string | null;
}

export function CodeExplorerView({
  files,
  activePath,
  onSelectPath,
  loading,
  error,
}: CodeExplorerViewProps) {
  const [copied, setCopied] = useState(false);

  const activeFile = files.find((f) => f.path === activePath) ?? files[0] ?? null;

  async function handleCopy() {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function handleDownload() {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.label;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 animate-pulse">
        <div className="h-8 w-64 bg-slate-100 rounded" />
        <div className="h-96 bg-slate-100 rounded" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-red-200 rounded-lg p-6 text-sm text-red-700">
        {error}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* File Tree */}
      <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-3 space-y-1">
        <div className="px-2 py-1.5 text-xs font-medium text-slate-500">
          python-service/
        </div>
        {files.map((file) => {
          const isActive = activeFile?.path === file.path;
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => onSelectPath(file.path)}
              className={`w-full text-left px-3 py-2 rounded-md transition-colors flex items-start gap-2.5 ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <FileCode2 className="w-4 h-4 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-mono font-medium truncate">{file.label}</div>
                <div
                  className={`text-xs truncate ${
                    isActive ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {file.role}
                </div>
              </div>
            </button>
          );
        })}
      </aside>

      {/* Code Viewer */}
      {activeFile && (
        <section className="lg:col-span-9 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 font-mono">
                python-service/{activeFile.path}
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                <span>{activeFile.role}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{activeFile.lines} lines</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Code'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download File
              </button>
            </div>
          </div>

          <div className="bg-slate-950 text-slate-100 overflow-x-auto max-h-[640px] overflow-y-auto">
            <table className="w-full border-collapse text-xs font-mono leading-relaxed">
              <tbody>
                {activeFile.content.split('\n').map((line, idx) => (
                  <tr key={idx} className="hover:bg-slate-900/70">
                    <td className="select-none text-right pr-4 pl-4 py-0.5 text-slate-500 tabular-nums w-12 align-top">
                      {idx + 1}
                    </td>
                    <td className="pr-4 py-0.5 whitespace-pre text-slate-100">{line}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
