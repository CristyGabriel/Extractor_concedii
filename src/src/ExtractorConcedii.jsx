import React, { useState, useCallback, useMemo } from "react";
import * as XLSX from "xlsx";
import { differenceInCalendarDays, isValid, parse, format } from "date-fns";
import { Upload, Trash2, Filter, Download, Printer, AlertTriangle, FileX, Calendar, Users } from "lucide-react";

/**
 * Construiește un obiect Date din zi, lună, an și validează cu date-fns.
 * @param {number} d - ziua
 * @param {number} m - luna
 * @param {number} y - anul
 * @returns {Date|null} - obiectul Date sau null dacă data nu este validă
 */
function makeDate(d, m, y) {
  const dd = String(d).padStart(2, "0");
  const mm = String(m).padStart(2, "0");
  const yyyy = String(y);
  const dt = parse(`${dd}.${mm}.${yyyy}`, "dd.MM.yyyy", new Date());
  return isValid(dt) ? dt : null;
}

/**
 * Formatează o dată JS în "dd.MM.yyyy"
 * @param {Date} d - data de formatat
 * @returns {string} - data formatată
 */
function fmt(d) {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

/**
 * Calculează durata în zile calendaristice (capete incluse)
 * @param {Date} start - data de început
 * @param {Date} end - data de sfârșit
 * @returns {number} - numărul de zile
 */
function durata(start, end) {
  return differenceInCalendarDays(end, start) + 1;
}

/**
 * Curăță textul de paranteză, linii noi, spații multiple
 * @param {string} raw - textul brut
 * @returns {string} - textul curățat
 */
function preclean(raw) {
  if (!raw) return "";
  
  let s = raw.toString();
  s = s.replace(/\([^)]*\)/g, " "); // elimină tot ce e între paranteză rotunde
  s = s.replace(/[\u2013\u2014\u2212]/g, "-"); // înlocuiește dash-uri tipografice cu '-'
  s = s.replace(/[\n\r\t]+/g, " "); // newline/tab -> spațiu
  s = s.replace(/\s{2,}/g, " ").trim(); // spații multiple -> unul singur
  s = s.replace(/[a-zA-Z]/g, ""); // elimina toate literele
  return s;
}

/**
 * Detectează date suspicioase și greșeli de formatare
 * @param {string} text - textul de analizat
 * @returns {Array} - lista cu erorile găsite
 */
function detectSuspiciousDates(text) {
  const errors = [];

  const pushAll = (re, reason) => {
    let m;
    // Reset regex pentru a evita problemele cu globalFlag
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) {
      errors.push({ 
        value: m[0], 
        index: m.index, 
        reason,
        context: text.slice(Math.max(0, m.index - 10), m.index + m[0].length + 10)
      });
      
      // Previne loop-ul infinit
      if (re.lastIndex === m.index) {
        re.lastIndex++;
      }
    }
  };

  // Detectează diverse formate greșite
  pushAll(/\b(\d{1,2})\.(\d{2})(\d{4})\b/g, "format greșit: dd.mmyyyy (lipsește punct între mm și yyyy)");
  pushAll(/\b(\d{2})(\d{2})\.(\d{4})\b/g, "format greșit: ddmm.yyyy (lipsește punct între dd și mm)");
  pushAll(/\b(\d{2})(\d{2})(\d{4})\b/g, "format greșit: ddmmyyyy (fără separatori)");
  pushAll(/\b(\d{1,2})\s*-\s*(\d{1,2})\.(\d{2})(\d{4})\b/g, "format greșit în interval: d-d.mmyyyy");

  // Verifică date cu separatori corecți dar imposibile
  const re_full_like = /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g;
  let m;
  while ((m = re_full_like.exec(text)) !== null) {
    const dd = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    const yyyy = parseInt(m[3], 10);
    const dt = makeDate(dd, mm, yyyy);
    if (!dt) {
      errors.push({ 
        value: m[0], 
        index: m.index, 
        reason: "dată imposibilă (dd.MM.yyyy)",
        context: text.slice(Math.max(0, m.index - 10), m.index + m[0].length + 10)
      });
    }
  }

  return errors;
}

/**
 * Extrage toate intervalele valide și zilele unice din text
 * @param {string} text - textul de analizat
 * @returns {Object} - obiect cu intervalele găsite și erorile
 */
function extractRanges(text) {
  const src = preclean(text);

  let work = src;
  const taken = [];

  // Helper pentru consumarea regex-urilor
    function consume(re, builder) {
      let m;
      while ((m = re.exec(work)) !== null) {
        const built = builder(m);
        if (built && built.start && built.end && isValid(built.start) && isValid(built.end)) {
          if (built.start.getTime() <= built.end.getTime()) {
            taken.push({ start: built.start, end: built.end });
            // mascăm bucata recunoscută
            const from = m.index;
            const to = m.index + m[0].length;
            work = work.slice(0, from) + " ".repeat(m[0].length) + work.slice(to);
            re.lastIndex = 0;
          }
        }
      }
    }

  // Pattern-uri de recunoaștere pentru diverse formate de date
  const patterns = [
    {
      regex: /\b(\d{1,2})\s*-\s*(\d{1,2})[.,](\d{1,2})[.,](\d{4})\b/g,
      builder: (m) => ({
        start: makeDate(m[1], m[3], m[4]),
        end: makeDate(m[2], m[3], m[4])
      })
    },
    {
      regex: /\b(\d{1,2})\.(\d{1,2})\s*-\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g,
      builder: (m) => ({
        start: makeDate(m[1], m[2], m[5]),
        end: makeDate(m[3], m[4], m[5])
      })
    },
    {
      regex: /\b(\d{1,2})\s*-\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g,
      builder: (m) => ({
        start: makeDate(m[1], m[3], m[4]),
        end: makeDate(m[2], m[3], m[4])
      })
    },
    {
      regex: /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\s*-\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g,
      builder: (m) => ({
        start: makeDate(m[1], m[2], m[3]),
        end: makeDate(m[4], m[5], m[6])
      })
    },
    {
      regex: /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g,
      builder: (m) => {
        const date = makeDate(m[1], m[2], m[3]);
        return { start: date, end: date };
      }
    }
  ];

  // Aplică toate pattern-urile
  patterns.forEach(({ regex, builder }) => {
    consume(regex, builder);
  });

  // Sortează și unifică intervalele suprapuse
  taken.sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged = [];
  
  for (const rng of taken) {
    if (merged.length === 0) {
      merged.push({ ...rng });
    } else {
      const last = merged[merged.length - 1];
      // Unifică dacă intervalele se suprapun sau sunt consecutive
      if (rng.start.getTime() <= last.end.getTime() + 24 * 3600 * 1000) {
        if (rng.end.getTime() > last.end.getTime()) {
          last.end = new Date(rng.end.getTime());
        }
      } else {
        merged.push({ ...rng });
      }
    }
  }

    // La final: ce nu a fost clasificat => necunoscut
  const errors = work
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 4) // ignorăm cuvinte foarte scurte
    .map((val) => ({ value: val, reason: "necunoscut" }));

  // Returnăm separat concediile și erorile
  return { merged: taken, errors };


}

/**
 * Construiește obiectul de ieșire pentru UI
 * @param {Array} rows - rândurile procesate din Excel
 * @returns {Array} - datele formatate pentru afișare
 */
function toOutputJSON(rows) {
  return rows.map((r) => {
    const { merged, errors } = extractRanges(r.raw);
    return {
      nume_angajat: r.name?.toString().trim() || "",
      text_original: r.raw?.toString().trim() || "",
      concedii: merged.map(({ start, end }) => ({
        start: fmt(start),
        end: fmt(end),
        durata_zile: durata(start, end),
      })),
      erori: errors,
    };
  });
}

/**
 * Componentă principală pentru extracția concediilor
 */
export default function ExtractorConcedii() {
  const [rows, setRows] = useState([]);
  const [output, setOutput] = useState(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Calculează statisticile
  const stats = useMemo(() => {
    if (!output) return null;
    
    const totalEmployees = output.length;
    const employeesWithVacations = output.filter(emp => emp.concedii.length > 0).length;
    const employeesWithErrors = output.filter(emp => emp.erori.length > 0).length;
    const totalVacationDays = output.reduce((sum, emp) => 
      sum + emp.concedii.reduce((empSum, vac) => empSum + vac.durata_zile, 0), 0
    );

    return {
      totalEmployees,
      employeesWithVacations,
      employeesWithErrors,
      totalVacationDays
    };
  }, [output]);

  /**
   * Gestionează încărcarea fișierului Excel
   */
  const handleFile = useCallback(async (file) => {
    setLoading(true);
    setError("");
    
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const wsName = wb.SheetNames[0];
      const ws = wb.Sheets[wsName];
      const json = XLSX.utils.sheet_to_json(ws, { defval: "" });

      if (json.length === 0) {
        throw new Error("Fișierul Excel este gol sau nu conține date valide");
      }

      const keys = Object.keys(json[0]);
      const nameKey = keys.find((k) => k.toLowerCase().includes("nume")) || keys[0];
      const zileKey = keys.find((k) => 
        k.toLowerCase().includes("zile") || 
        k.toLowerCase().includes("concedi") ||
        k.toLowerCase().includes("data")
      ) || keys[1];

      if (!nameKey || !zileKey) {
        throw new Error("Nu s-au putut identifica coloanele pentru nume și zile");
      }

      const parsed = json
        .map((r) => ({
          name: r[nameKey] ?? "",
          raw: r[zileKey] ?? "",
        }))
        .filter(r => r.name.toString().trim() !== ""); // elimină rândurile fără nume

      if (parsed.length === 0) {
        throw new Error("Nu s-au găsit angajați valizi în fișier");
      }

      setRows(parsed);
      setOutput(null);
    } catch (err) {
      setError(`Eroare la încărcarea fișierului: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Calculează și filtrează rezultatele
   */
  const compute = useCallback(() => {
    if (rows.length === 0) return;

    setLoading(true);
    try {
      const data = toOutputJSON(rows);
      
      if (startDate && endDate) {
        const dtStart = parse(startDate, "yyyy-MM-dd", new Date());
        const dtEnd = parse(endDate, "yyyy-MM-dd", new Date());
        
        if (isValid(dtStart) && isValid(dtEnd)) {
          const filtered = data
            .map((emp) => ({
              ...emp,
              concedii: emp.concedii.filter((c) => {
                const start = parse(c.start, "dd.MM.yyyy", new Date());
                const end = parse(c.end, "dd.MM.yyyy", new Date());
                return start <= dtEnd && end >= dtStart;
              }),
            }))
            .filter((emp) => emp.concedii.length > 0 || emp.erori.length > 0);
          
          setOutput(filtered);
        } else {
          setOutput(data);
        }
      } else {
        setOutput(data);
      }
    } catch (err) {
      setError(`Eroare la procesarea datelor: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, [rows, startDate, endDate]);

  /**
   * Resetează toate datele
   */
  const resetAll = useCallback(() => {
    setRows([]);
    setOutput(null);
    setStartDate("");
    setEndDate("");
    setError("");
  }, []);

  /**
   * Descarcă rezultatele ca JSON
   */
  const downloadResults = useCallback(() => {
    if (!output) return;
    
    const exportData = {
      metadata: {
        exported_at: new Date().toISOString(),
        total_employees: stats?.totalEmployees || 0,
        filter_period: startDate && endDate ? { start: startDate, end: endDate } : null
      },
      data: output
    };
    
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { 
      type: "application/json" 
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `concedii_${format(new Date(), "yyyy-MM-dd_HH-mm")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [output, stats, startDate, endDate]);

  /**
   * Printează rezultatele
   */
  const printResults = useCallback(() => {
    if (!output) return;
    
    const printWindow = window.open("", "", "width=800,height=600");
    const content = `
      <html>
        <head>
          <title>Rezultate Concedii - ${format(new Date(), "dd.MM.yyyy")}</title>
          <style>
            body { font-family: 'Segoe UI', Arial, sans-serif; padding: 20px; color: #334155; }
            .header { border-bottom: 2px solid #e2e8f0; padding-bottom: 15px; margin-bottom: 20px; }
            .header h1 { margin: 0; color: #1e293b; }
            .header .meta { color: #64748b; font-size: 14px; margin-top: 5px; }
            .stats { background: #f8fafc; padding: 15px; border-radius: 8px; margin-bottom: 20px; }
            .stats h3 { margin: 0 0 10px 0; color: #475569; }
            .stat-item { display: inline-block; margin-right: 20px; }
            .emp { margin-bottom: 25px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 15px; }
            .emp-header { display: flex; justify-content: between; align-items: center; margin-bottom: 10px; }
            .emp-name { font-size: 18px; font-weight: 600; color: #1e293b; margin: 0; }
            .error-badge { background: #fef2f2; color: #dc2626; padding: 4px 8px; border-radius: 4px; font-size: 12px; }
            ul { margin: 5px 0; padding-left: 20px; }
            li { margin-bottom: 3px; }
            .vacation-item { background: #f0fdf4; padding: 6px 10px; border-radius: 4px; margin-bottom: 4px; }
            .errors { background: #fef2f2; padding: 10px; border-radius: 4px; margin-top: 10px; }
            .error-item { color: #dc2626; font-size: 13px; margin-bottom: 2px; }
            .no-data { color: #94a3b8; font-style: italic; }
            @media print {
              body { padding: 10px; }
              .emp { break-inside: avoid; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>Rezultate Concedii</h1>
            <div class="meta">Generat la: ${format(new Date(), "dd.MM.yyyy HH:mm")}${
              startDate && endDate ? ` | Perioada: ${startDate} - ${endDate}` : ""
            }</div>
          </div>
          
          ${stats ? `
          <div class="stats">
            <h3>Statistici</h3>
            <span class="stat-item"><strong>${stats.totalEmployees}</strong> angajați</span>
            <span class="stat-item"><strong>${stats.employeesWithVacations}</strong> cu concedii</span>
            <span class="stat-item"><strong>${stats.employeesWithErrors}</strong> cu erori</span>
            <span class="stat-item"><strong>${stats.totalVacationDays}</strong> zile totale</span>
          </div>
          ` : ""}

          ${output
            .map(
              (emp) => `
            <div class="emp">
              <div class="emp-header">
                <h2 class="emp-name">${emp.nume_angajat || "(fără nume)"}</h2>
                ${emp.erori.length > 0 ? '<span class="error-badge">Date nerecunoscute</span>' : ""}
              </div>
              
              ${emp.concedii.length > 0
                ? emp.concedii
                    .map(
                      (c) => `<div class="vacation-item">${c.start} - ${c.end} <strong>(${c.durata_zile} zile)</strong></div>`
                    )
                    .join("")
                : '<div class="no-data">Nu s-au identificat concedii valide în perioada selectată</div>'}

              ${emp.erori.length > 0
                ? `<div class="errors">
                     <strong>Date nerecunoscute:</strong><br>
                     ${emp.erori.map(e => `<div class="error-item">• ${e.value} (${e.reason})</div>`).join("")}
                   </div>`
                : ""}
            </div>`
            )
            .join("")}
        </body>
      </html>`;
    
    printWindow.document.write(content);
    printWindow.document.close();
    printWindow.print();
  }, [output, stats, startDate, endDate]);

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 text-slate-900 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* Header */}
        <header className="bg-white rounded-2xl shadow-xl p-6 md:p-8 border border-slate-200">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div>
              <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 mb-2">
                Extractor Concedii
              </h1>
              <p className="text-slate-600 text-sm md:text-base max-w-2xl">
                Încarcă un fișier Excel cu datele angajaților, identifică automat intervalele de concediu 
                și marchează erorile de formatare pentru o analiză precisă.
              </p>
            </div>
            
            <div className="flex flex-wrap gap-3">
              <label className={`flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-md bg-white border-2 border-indigo-200 hover:border-indigo-300 hover:bg-indigo-50 cursor-pointer transition-all duration-200 ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}>
                <Upload className="w-4 h-4 text-indigo-600" />
                <span className="text-sm font-medium text-indigo-700">
                  {loading ? 'Se încarcă...' : 'Încarcă Excel'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  disabled={loading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                  }}
                />
              </label>
              
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-3 py-2.5 rounded-xl shadow-md bg-white text-sm border-2 border-slate-200 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100 transition-all"
                placeholder="Data început"
              />
              
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-3 py-2.5 rounded-xl shadow-md bg-white text-sm border-2 border-slate-200 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100 transition-all"
                placeholder="Data sfârșit"
              />
              
              <button
                onClick={compute}
                disabled={rows.length === 0 || loading}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-md bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 font-medium"
              >
                <Filter className="w-4 h-4" />
                <span className="text-sm">{loading ? 'Procesez...' : 'Procesează'}</span>
              </button>
              
              <button
                onClick={resetAll}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-md bg-slate-200 hover:bg-slate-300 transition-all duration-200 font-medium text-slate-700"
              >
                <Trash2 className="w-4 h-4" />
                <span className="text-sm">Reset</span>
              </button>
            </div>
          </div>
        </header>

        {/* Error Display */}
        {error && (
          <div className="bg-red-50 border-l-4 border-red-400 p-4 rounded-lg shadow-md">
            <div className="flex items-center">
              <AlertTriangle className="w-5 h-5 text-red-400 mr-2" />
              <p className="text-red-800 font-medium">Eroare</p>
            </div>
            <p className="text-red-700 mt-1">{error}</p>
          </div>
        )}

        {/* Statistics */}
        {stats && (
          <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
            <h2 className="text-xl font-semibold text-slate-800 mb-4 flex items-center gap-2">
              <Users className="w-5 h-5 text-indigo-600" />
              Statistici
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-indigo-50 rounded-xl p-4 text-center">
                <div className="text-2xl font-bold text-indigo-600">{stats.totalEmployees}</div>
                <div className="text-sm text-indigo-700">Angajați totali</div>
              </div>
              <div className="bg-emerald-50 rounded-xl p-4 text-center">
                <div className="text-2xl font-bold text-emerald-600">{stats.employeesWithVacations}</div>
                <div className="text-sm text-emerald-700">Cu concedii</div>
              </div>
              <div className="bg-amber-50 rounded-xl p-4 text-center">
                <div className="text-2xl font-bold text-amber-600">{stats.employeesWithErrors}</div>
                <div className="text-sm text-amber-700">Cu erori</div>
              </div>
              <div className="bg-blue-50 rounded-xl p-4 text-center">
                <div className="text-2xl font-bold text-blue-600">{stats.totalVacationDays}</div>
                <div className="text-sm text-blue-700">Zile totale</div>
              </div>
            </div>
          </div>
        )}

        {/* Results */}
        {output && (
          <section className="bg-white rounded-2xl shadow-lg border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-6 border-b border-slate-200">
              <h2 className="text-2xl font-semibold text-slate-800 flex items-center gap-2">
                <Calendar className="w-6 h-6 text-indigo-600" />
                Rezultate ({output.length} angajați)
              </h2>
              <div className="flex gap-3">
                <button
                  onClick={downloadResults}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 transition-all shadow-md font-medium"
                >
                  <Download className="w-4 h-4" />
                  <span className="text-sm">Descarcă JSON</span>
                </button>
                <button
                  onClick={printResults}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 transition-all shadow-md font-medium"
                >
                  <Printer className="w-4 h-4" />
                  <span className="text-sm">Printează</span>
                </button>
              </div>
            </div>

            <div className="p-6">
              {output.length === 0 ? (
                <div className="text-center py-12">
                  <FileX className="w-12 h-12 text-slate-400 mx-auto mb-3" />
                  <p className="text-slate-600 text-lg">Nu au fost găsite rezultate pentru criteriile selectate</p>
                </div>
              ) : (
                <div className="grid gap-6">
                  {output.map((emp, i) => (
                    <div key={i} className="border border-slate-200 rounded-xl p-5 shadow-sm bg-gradient-to-r from-slate-50 to-white">
                      <div className="flex items-start justify-between mb-4">
                        <h3 className="font-semibold text-lg text-slate-800">
                          {emp.nume_angajat || "(fără nume)"}
                        </h3>
                        {emp.erori && emp.erori.length > 0 && (
                          <div className="flex items-center gap-2 px-3 py-1 bg-red-100 text-red-700 rounded-full">
                            <AlertTriangle className="w-4 h-4" />
                            <span className="text-sm font-medium">{emp.erori.length} erori</span>
                          </div>
                        )}
                      </div>

                      {/* Text original */}
                      {emp.text_original && (
                        <div className="mb-4 p-3 bg-slate-100 rounded-lg">
                          <p className="text-xs text-slate-600 mb-1">Text original:</p>
                          <p className="text-sm text-slate-700 italic">"{emp.text_original}"</p>
                        </div>
                      )}

                      {/* Lista concedii valide */}
                      {emp.concedii && emp.concedii.length > 0 ? (
                        <div className="mb-4">
                          <h4 className="text-sm font-medium text-slate-700 mb-2">Concedii identificate:</h4>
                          <div className="space-y-2">
                            {emp.concedii.map((c, j) => (
                              <div key={j} className="flex items-center justify-between p-3 bg-emerald-50 rounded-lg border border-emerald-200">
                                <div className="flex items-center gap-3">
                                  <Calendar className="w-4 h-4 text-emerald-600" />
                                  <span className="font-medium text-emerald-800">
                                    {c.start} - {c.end}
                                  </span>
                                </div>
                                <span className="px-2 py-1 bg-emerald-200 text-emerald-800 rounded-full text-sm font-medium">
                                  {c.durata_zile} {c.durata_zile === 1 ? 'zi' : 'zile'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="mb-4 p-3 bg-slate-100 rounded-lg">
                          <p className="text-sm text-slate-600 italic flex items-center gap-2">
                            <FileX className="w-4 h-4" />
                            Nu s-au identificat concedii valide în perioada selectată
                          </p>
                        </div>
                      )}

                      {/* Erori afișate clar */}
                      {emp.erori && emp.erori.length > 0 && (
                        <div className="border border-red-200 rounded-lg p-4 bg-red-50">
                          <h4 className="text-sm font-medium text-red-800 mb-2 flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4" />
                            Date nerecunoscute ({emp.erori.length}):
                          </h4>
                          <div className="space-y-2">
                            {emp.erori.map((e, idx) => (
                              <div key={idx} className="text-sm">
                                <div className="flex items-start gap-2">
                                  <span className="text-red-600 font-mono bg-red-100 px-2 py-1 rounded">
                                    {typeof e === 'string' ? e : e.value}
                                  </span>
                                  {typeof e === 'object' && e.reason && (
                                    <span className="text-red-700 text-xs italic">
                                      {e.reason}
                                    </span>
                                  )}
                                </div>
                                {typeof e === 'object' && e.context && (
                                  <div className="text-xs text-red-600 mt-1 ml-2">
                                    Context: "...{e.context}..."
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Instructions */}
        {!rows.length && !loading && (
          <div className="bg-white rounded-2xl shadow-lg p-8 border border-slate-200">
            <h2 className="text-xl font-semibold text-slate-800 mb-4">Cum să folosești aplicația</h2>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <h3 className="font-medium text-slate-700 mb-2">Formatul fișierului Excel</h3>
                <ul className="text-sm text-slate-600 space-y-1">
                  <li>• Prima coloană trebuie să conțină numele angajaților</li>
                  <li>• A doua coloană trebuie să conțină zilele de concediu</li>
                  <li>• Se acceptă formate: .xlsx și .xls</li>
                  <li>• Prima linie poate conține anteturile coloanelor</li>
                </ul>
              </div>
              <div>
                <h3 className="font-medium text-slate-700 mb-2">Formate de dată acceptate</h3>
                <ul className="text-sm text-slate-600 space-y-1">
                  <li>• Zile unice: <code className="bg-slate-100 px-1 rounded">15.03.2024</code></li>
                  <li>• Intervale: <code className="bg-slate-100 px-1 rounded">15.03.2024-20.03.2024</code></li>
                  <li>• Intervale scurte: <code className="bg-slate-100 px-1 rounded">15-20.03.2024</code></li>
                  <li>• Multiple intervale în aceeași celulă</li>
                </ul>
              </div>
            </div>
            <div className="mt-6 p-4 bg-amber-50 rounded-lg border border-amber-200">
              <p className="text-sm text-amber-800">
                <strong>Notă:</strong> Aplicația detectează automat erorile de formatare și le marchează pentru 
                corectare. Textul din paranteză este ignorat în procesarea datelor.
              </p>
            </div>
          </div>
        )}

        {/* Footer */}
        <footer className="text-center text-sm text-slate-500 py-4">
          <p>Extractor Concedii v2.0 - Procesare inteligentă a datelor de concediu</p>
        </footer>
      </div>
    </div>
  );
}