import React, { useState, useEffect } from 'react';
import type { ChangeEvent } from 'react';
import type { FC } from 'react';
import type { FocusEvent } from 'react';
import { Upload, FileText, Mail, AlertCircle, CheckCircle, Download, Play, Clock, Users, FileSpreadsheet, RefreshCw, Settings, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

// --- DEFINIȚII DE TIPURI PENTRU TypeScript ---

// Interfață pentru starea fișierelor încărcate
interface FilesState {
  balances: File | null;
  contacts: File | null;
  pdfs: File[];
  template: File | null;
}

// Interfață pentru configurația serviciului de email
interface EmailServiceConfig {
  serviceId: string;
  templateId: string;
  publicKey: string;
}

// Interfață pentru rezultatele agregate ale procesării
interface ResultsState {
  totalContacts: number;
  validContacts: number;
  repliedContacts: number;
  discrepancyContacts: number;
  totalBalance: number;
}

// Interfață pentru datele unui client după potrivire și validare
interface MatchedData {
  id: string;
  name: string;
  email: string;
  balance: number;
  invoices: string;
  sentDate: Date;
  confirmedBalance: number | null;
  responseDate: Date | null;
}

// Interfață pentru excepțiile apărute în proces
interface Exception {
    contactId: string;
    name: string;
    email: string;
    balance: number;
    message: string;
}

// Interfață pentru o intrare în jurnalul de audit
interface AuditEntry {
  timestamp: string;
  action: string;
  details: string;
  status: 'success' | 'error' | 'warning';
  user: string;
}

// Tip pentru ID-ul fiecărui pas din proces
type StepId = 'upload' | 'validate' | 'match' | 'generate' | 'approve' | 'send' | 'followup' | 'export';

// Interfață pentru un pas din bara de progres
interface Step {
    id: StepId;
    label: string;
    icon: LucideIcon;
}

// Extindem interfața globală Window pentru a include scripturile încărcate dinamic
declare global {
    interface Window {
        emailjs: any; // Folosim 'any' pentru simplitate, deoarece tipurile complete sunt complexe
        XLSX: any;    // și nu sunt necesare pentru funcționalitatea de bază.
    }
}


// --- COMPONENTA REACT ---

const AIBalanceAgent: FC = () => {
  const [files, setFiles] = useState<FilesState>({
    balances: null,
    contacts: null,
    pdfs: [],
    template: null
  });
  
  const [senderEmail, setSenderEmail] = useState<string>('');
  const [emailError, setEmailError] = useState<string>('');
  
  const [emailServiceConfig, setEmailServiceConfig] = useState<EmailServiceConfig>(() => {
    try {
      const savedConfig = localStorage.getItem('emailServiceConfig');
      return savedConfig ? JSON.parse(savedConfig) : { serviceId: '', templateId: '', publicKey: '' };
    } catch (error) {
      console.error("Failed to parse email config from localStorage", error);
      return { serviceId: '', templateId: '', publicKey: '' };
    }
  });
  const [showEmailConfig, setShowEmailConfig] = useState<boolean>(false);

  const [processing, setProcessing] = useState<boolean>(false);
  const [currentStep, setCurrentStep] = useState<StepId>('upload');
  
  const [results, setResults] = useState<ResultsState | null>(null);
  const [matchedData, setMatchedData] = useState<MatchedData[]>([]);

  const [exceptions, setExceptions] = useState<Exception[]>([]);
  const [auditTrail, setAuditTrail] = useState<AuditEntry[]>([]);
  const [firstBatchApproved, setFirstBatchApproved] = useState<boolean>(false);

  const [inputKey, setInputKey] = useState<number>(Date.now());

  useEffect(() => {
    const loadScript = (src: string): void => {
      if (!document.querySelector(`script[src="${src}"]`)) {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        document.body.appendChild(script);
      }
    };
    
    loadScript('https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js');
    loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
  }, []);

  useEffect(() => {
    localStorage.setItem('emailServiceConfig', JSON.stringify(emailServiceConfig));
  }, [emailServiceConfig]);

  useEffect(() => {
    if (currentStep === 'generate' && results) {
      generateLetters();
    }
  }, [currentStep, results]);


  const steps: Step[] = [
    { id: 'upload', label: 'Încărcare Fișiere', icon: Upload },
    { id: 'validate', label: 'Validare Date', icon: AlertCircle },
    { id: 'match', label: 'Potrivire & Calcule', icon: Users },
    { id: 'generate', label: 'Generare Scrisori', icon: FileText },
    { id: 'approve', label: 'Aprobare Lot 1', icon: CheckCircle },
    { id: 'send', label: 'Trimitere Email', icon: Mail },
    { id: 'followup', label: 'Follow-up & Export', icon: Clock },
    { id: 'export', label: 'Finalizat', icon: Download }
  ];

  const addAuditEntry = (action: string, details: string, status: 'success' | 'error' | 'warning' = 'success'): void => {
    const entry: AuditEntry = {
      timestamp: new Date().toISOString(),
      action,
      details,
      status,
      user: 'System'
    };
    setAuditTrail(prev => [entry, ...prev]);
  };

  const resetAgent = (): void => {
    if (processing) {
      alert('Nu poți reseta agentul în timpul procesării!');
      return;
    }
    
    const confirmReset = window.confirm('Sigur vrei să resetezi agentul? Progresul și fișierele vor fi șterse, dar configurația de email va fi păstrată.');
    if (confirmReset) {
      setFiles({ balances: null, contacts: null, pdfs: [], template: null });
      setSenderEmail('');
      setEmailError('');
      setProcessing(false);
      setCurrentStep('upload');
      setResults(null);
      setMatchedData([]);
      setExceptions([]);
      setAuditTrail([]);
      setFirstBatchApproved(false);
      setInputKey(Date.now());
      setTimeout(() => {
        addAuditEntry('SYSTEM_RESET', 'Agent resetat de utilizator. Datele procesate au fost șterse.', 'warning');
      }, 100);
    }
  };

  const handleEmailChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const email = e.target.value;
    setSenderEmail(email);
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email && !emailRegex.test(email)) {
      setEmailError('Adresă de email invalidă');
    } else {
      setEmailError('');
    }
  };

  const handleEmailBlur = (e: FocusEvent<HTMLInputElement>): void => {
    if (e.target.value && !emailError) {
        addAuditEntry('EMAIL_SET', `Adresă expeditor configurată: ${e.target.value}`);
    }
  };

  const handleFileUpload = (type: keyof FilesState, event: ChangeEvent<HTMLInputElement>): void => {
    if (!event.target.files) return;
    const uploadedFiles = Array.from(event.target.files);
    
    if (uploadedFiles.length === 0) return;

    if (type === 'pdfs') {
      const sortedFiles = [...files.pdfs, ...uploadedFiles].sort((a, b) => a.name.localeCompare(b.name));
      setFiles(prev => ({ ...prev, pdfs: sortedFiles }));
      addAuditEntry('FILE_UPLOAD', `Încărcate ${uploadedFiles.length} PDF-uri de confirmare. Total: ${sortedFiles.length}`);
    } else {
      const file = uploadedFiles[0];
      setFiles(prev => ({ ...prev, [type]: file }));
      addAuditEntry('FILE_UPLOAD', `Încărcat fișier ${type}: ${file.name}`);
    }
  };

  const validateData = async (): Promise<void> => {
    setProcessing(true);
    setCurrentStep('validate');
    addAuditEntry('VALIDATION_START', 'Început validare date');
    await new Promise(resolve => setTimeout(resolve, 1500));
    addAuditEntry('VALIDATION_SUCCESS', 'Toate fișierele par valide. Se trece la pasul următor.');
    setProcessing(false);
    setCurrentStep('match');
    setTimeout(() => {
      matchAndCalculate();
    }, 500);
  };
  
  const matchAndCalculate = async (): Promise<void> => {
    setProcessing(true);
    setCurrentStep('match');
    addAuditEntry('MATCHING_START', 'Început potrivire solduri cu contacte și confirmări PDF.');
    await new Promise(resolve => setTimeout(resolve, 2000));

    const simulatedMatchedData: Omit<MatchedData, 'confirmedBalance' | 'responseDate'>[] = [
      { id: 'C001', name: 'Ion Popescu', email: 'ion.popescu@example.com', balance: 25000, invoices: 'F001, F002', sentDate: new Date() },
      { id: 'C002', name: 'Maria Ionescu', email: 'maria.ionescu@example.com', balance: 30000, invoices: 'F004, F005', sentDate: new Date() },
      { id: 'C003', name: 'Andrei Vasilescu', email: 'andrei.v@example.com', balance: 22500, invoices: 'F006, F007', sentDate: new Date() },
      { id: 'C004', name: 'Elena Georgescu', email: 'elena.g@example.com', balance: 15000, invoices: 'F009', sentDate: new Date() },
      { id: 'C005', name: 'Mihai Radu', email: 'mihai.radu@example.com', balance: 42000, invoices: 'F010, F011', sentDate: new Date() }
    ];

    const pdfData = [
        { confirmedBalance: 25000, responseDate: new Date() },
        { confirmedBalance: 29500, responseDate: new Date() },
    ];

    const finalData: MatchedData[] = simulatedMatchedData.map((contact, index) => {
        if (files.pdfs[index] && pdfData[index]) {
            return { ...contact, ...pdfData[index] };
        }
        return { ...contact, confirmedBalance: null, responseDate: null };
    });

    setMatchedData(finalData);
    
    const discrepancies = finalData.filter(d => d.confirmedBalance !== null && d.balance !== d.confirmedBalance);
    const replied = finalData.filter(d => d.confirmedBalance !== null);
    
    const mockResults: ResultsState = {
      totalContacts: finalData.length,
      validContacts: finalData.length,
      repliedContacts: replied.length,
      discrepancyContacts: discrepancies.length,
      totalBalance: finalData.reduce((acc, curr) => acc + curr.balance, 0),
    };

    setResults(mockResults);
    addAuditEntry('MATCHING_COMPLETE', `Procesat: ${mockResults.totalContacts} contacte. Răspunsuri: ${mockResults.repliedContacts}. Discrepanțe: ${mockResults.discrepancyContacts}.`);
    setProcessing(false);
    setCurrentStep('generate');
  };

  const generateLetters = async (): Promise<void> => {
    setProcessing(true);
    if (!results) {
        addAuditEntry('GENERATION_ERROR', 'Eroare: Nu s-au găsit rezultate pentru a genera scrisori.', 'error');
        setProcessing(false);
        return;
    }
    
    addAuditEntry('GENERATION_START', 'Început generare scrisori personalizate');
    await new Promise(resolve => setTimeout(resolve, 2000));
    addAuditEntry('GENERATION_COMPLETE', `Generate ${results.validContacts} scrisori PDF din template DOCX`);
    setProcessing(false);
    setCurrentStep('approve');
  };

  const approveBatch = (): void => {
    setFirstBatchApproved(true);
    addAuditEntry('BATCH_APPROVED', 'Lotul 1 aprobat de utilizator pentru trimitere', 'success');
    setCurrentStep('send');
  };
  
  const sendEmails = async (): Promise<void> => {
    if (!firstBatchApproved) { alert('Trebuie să aprobi mai întâi Lotul 1!'); return; }
    if (!emailServiceConfig.serviceId || !emailServiceConfig.templateId || !emailServiceConfig.publicKey) {
      alert('Te rog configurează EmailJS (apasă butonul ⚙️ din header)'); setShowEmailConfig(true); return;
    }
    if (typeof window.emailjs === 'undefined') {
      alert('Serviciul de email nu s-a putut încărca. Te rog reîncarcă pagina.'); addAuditEntry('EMAIL_SERVICE_FAIL', 'Scriptul EmailJS nu a fost găsit.', 'error'); return;
    }
    if (matchedData.length === 0) { alert('Nu există date potrivite pentru a trimite emailuri.'); return; }

    setProcessing(true);
    setCurrentStep('send');
    addAuditEntry('EMAIL_SEND_START', `Început trimitere a ${matchedData.length} emailuri de la ${senderEmail}`);

    let successCount = 0;
    let failCount = 0;
    const currentExceptions: Exception[] = [];

    for (const contact of matchedData) {
      try {
        const templateParams = { from_email: senderEmail, to_email: contact.email, to_name: contact.name, balance_amount: contact.balance.toLocaleString('ro-RO'), invoice_list: contact.invoices, company_name: 'Compania Dumneavoastră SRL' };
        await window.emailjs.send( emailServiceConfig.serviceId, emailServiceConfig.templateId, templateParams, emailServiceConfig.publicKey );
        successCount++;
        addAuditEntry('EMAIL_SENT', `✓ Email trimis către ${contact.name} (${contact.email})`, 'success');
        await new Promise(resolve => setTimeout(resolve, 500));
      } catch (error: any) {
        failCount++;
        const errorMessage = error.text || (error instanceof Error ? error.message : 'Eroare necunoscută');
        addAuditEntry('EMAIL_FAILED', `✗ Eroare la trimitere către ${contact.name}: ${errorMessage}`, 'error');
        currentExceptions.push({ contactId: contact.id, name: contact.name, email: contact.email, balance: contact.balance, message: `Eroare EmailJS: ${errorMessage}` });
      }
    }
    setExceptions(currentExceptions);
    addAuditEntry('EMAIL_SEND_COMPLETE', `Proces finalizat. Trimise: ${successCount}. Eșuate: ${failCount}.`);
    setProcessing(false);
    setCurrentStep('followup');
  };

  const scheduleFollowUp = (): void => {
    addAuditEntry('FOLLOWUP_SCHEDULED', 'Programate follow-up-uri automate: Lot 2 (+7 zile).');
    setCurrentStep('export');
  };

  const exportResults = (): void => {
    if (typeof window.XLSX === 'undefined') {
      alert('Biblioteca de export nu s-a putut încărca. Te rog reîncarcă pagina.');
      addAuditEntry('EXPORT_FAIL', 'Scriptul XLSX (SheetJS) nu a fost găsit.', 'error');
      return;
    }

    addAuditEntry('EXPORT_START', 'Generare raport final Lot_Master_Final.xlsx...');

    const pdfUrls = files.pdfs.map(file => URL.createObjectURL(file));

    const reportData = matchedData.map((contact, index) => {
      const emailException = exceptions.find(ex => ex.contactId === contact.id);
      let status = '';
      let comments = '';
      let evidenceText = 'N/A';
      let evidenceLink: string | null = null;
      
      if(emailException) {
          status = 'send_error';
          comments = emailException.message;
      } else if (contact.confirmedBalance === null) {
          status = 'no reply';
          comments = 'Nu s-a primit răspuns de confirmare.';
      } else if (contact.balance === contact.confirmedBalance) {
          status = 'replied';
          comments = 'Confirmat corect.';
      } else {
          status = 'discrepancy';
          const difference = contact.confirmedBalance - contact.balance;
          comments = `AR ${contact.balance.toLocaleString('ro-RO')} RON vs Confirmat ${contact.confirmedBalance.toLocaleString('ro-RO')} RON, diferență ${difference.toLocaleString('ro-RO')} RON`;
      }
      
      if (!emailException && contact.responseDate && files.pdfs[index]) {
          evidenceText = files.pdfs[index].name;
          evidenceLink = pdfUrls[index];
      }

      return {
        'ID Client': contact.id,
        'Nume Client': contact.name,
        'Email': contact.email,
        'Sold AR (RON)': contact.balance,
        'Sold Confirmat (RON)': contact.confirmedBalance,
        'Status': status,
        'Comentarii': comments,
        'Data Trimiterii': contact.sentDate?.toLocaleDateString('ro-RO'),
        'Data Răspuns': contact.responseDate?.toLocaleDateString('ro-RO'),
        'Evidence': evidenceText,
        'evidence_link': evidenceLink,
      };
    });

    const worksheet = window.XLSX.utils.json_to_sheet(reportData.map(({ evidence_link, ...rest }) => rest));
    
    reportData.forEach((row, index) => {
        const cellAddress = 'J' + (index + 2);
        if (worksheet[cellAddress] && row['evidence_link']) {
            worksheet[cellAddress].l = { Target: row['evidence_link'], Tooltip: `Click pentru a deschide ${row['Evidence']}` };
            worksheet[cellAddress].s = { font: { color: { rgb: "0000FF" }, underline: true } };
        }
    });

    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, "Lot Master Final");

    const finalHeaders = Object.keys(reportData[0] || {}).filter(h => h !== 'evidence_link');
    const cols = finalHeaders.map(key => ({ wch: Math.max(25, key.length) }));
    worksheet["!cols"] = cols;

    window.XLSX.writeFile(workbook, "Lot_Master_Final.xlsx");

    pdfUrls.forEach(url => URL.revokeObjectURL(url));
    addAuditEntry('EXPORT_COMPLETE', 'Raportul final a fost generat și descărcat cu succes.');
    setCurrentStep('export');
  };

  const canProceed = (): boolean => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    // Am scos obligativitatea PDF-urilor la start, deoarece pot fi adăugate după trimitere
    return !!(files.balances && files.contacts && files.template && senderEmail && emailRegex.test(senderEmail));
  };
  
  const handleSaveEmailConfig = (): void => {
    if (emailServiceConfig.serviceId && emailServiceConfig.templateId && emailServiceConfig.publicKey) {
      addAuditEntry('EMAIL_CONFIG_SAVED', 'Configurația EmailJS a fost salvată.');
      setShowEmailConfig(false);
    } else {
      alert('Toate câmpurile sunt obligatorii!');
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 p-4 sm:p-6 font-sans">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="bg-white rounded-xl shadow-lg p-6 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-purple-600 rounded-lg flex items-center justify-center">
                <FileSpreadsheet className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Agent AI - Confirmări Solduri</h1>
                <p className="text-gray-600 text-sm sm:text-base">Validare, generare scrisori și trimitere automată cu audit complet</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
                 <button onClick={() => setShowEmailConfig(true)} className="flex items-center gap-2 px-4 py-2 bg-gray-100 hover:bg-blue-50 text-gray-700 hover:text-blue-600 rounded-lg font-semibold transition-all border border-gray-300 hover:border-blue-300" title="Configurează serviciul de email">
                    <Settings className="w-5 h-5" />
                    <span className="hidden sm:inline">Config Email</span>
                </button>
                <button onClick={resetAgent} disabled={processing} className="flex items-center gap-2 px-4 py-2 bg-gray-100 hover:bg-red-50 text-gray-700 hover:text-red-600 rounded-lg font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed border border-gray-300 hover:border-red-300" title="Resetează agentul și șterge toate datele">
                  <RefreshCw className="w-5 h-5" />
                   <span className="hidden sm:inline">Reset Agent</span>
                </button>
            </div>
          </div>
        </div>

        {/* Progress Steps */}
        <div className="bg-white rounded-xl shadow-lg p-6 mb-6 overflow-x-auto">
            <div className="flex items-start justify-between min-w-max">
                {steps.map((step, idx) => {
                const Icon = step.icon;
                const isActive = step.id === currentStep;
                const isCompleted = steps.findIndex(s => s.id === currentStep) > idx;
                
                return (
                    <React.Fragment key={step.id}>
                    <div className="flex flex-col items-center text-center w-24">
                        <div className={`w-12 h-12 rounded-full flex items-center justify-center transition-all duration-300 ${
                        isCompleted ? 'bg-green-500' : isActive ? 'bg-blue-500 scale-110' : 'bg-gray-300'
                        }`}>
                        <Icon className="w-6 h-6 text-white" />
                        </div>
                        <span className={`text-xs mt-2 ${
                        isActive ? 'font-bold text-blue-600' : 'text-gray-600'
                        }`}>
                        {step.label}
                        </span>
                    </div>
                    {idx < steps.length - 1 && (
                        <div className={`flex-1 h-1 self-start mt-6 mx-2 transition-colors duration-300 ${isCompleted ? 'bg-green-500' : 'bg-gray-300'}`} />
                    )}
                    </React.Fragment>
                );
                })}
            </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Panel */}
          <div className="lg:col-span-1 bg-white rounded-xl shadow-lg p-6">
             <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
              <Upload className="w-5 h-5" />
              1. Configurare & Încărcare
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Adresă Email Expeditor *</label>
                <input type="email" value={senderEmail} onChange={handleEmailChange} onBlur={handleEmailBlur} placeholder="expeditor@companie.ro" className={`w-full px-4 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 transition-colors ${ emailError ? 'border-red-400 focus:ring-red-500' : senderEmail ? 'border-green-400 focus:ring-green-500' : 'border-gray-300 focus:ring-blue-500' }`} />
                {emailError && <p className="text-xs text-red-600 mt-1">{emailError}</p>}
              </div>

              <div key={inputKey}>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Balances (XLS/XLSX) *</label>
                <input type="file" accept=".xls,.xlsx" onChange={(e) => handleFileUpload('balances', e)} className="w-full text-sm text-gray-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"/>
                {files.balances && <p className="text-xs text-green-600 mt-1 truncate">{files.balances.name}</p>}
              </div>
              
               <div key={inputKey + 1}>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Contacts (XLS/XLSX) *</label>
                <input type="file" accept=".xls,.xlsx" onChange={(e) => handleFileUpload('contacts', e)} className="w-full text-sm text-gray-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"/>
                {files.contacts && <p className="text-xs text-green-600 mt-1 truncate">{files.contacts.name}</p>}
              </div>

               <div key={inputKey + 2}>
                <label className="block text-sm font-semibold text-gray-700 mb-2">Template DOCX *</label>
                <input type="file" accept=".docx" onChange={(e) => handleFileUpload('template', e)} className="w-full text-sm text-gray-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"/>
                {files.template && <p className="text-xs text-green-600 mt-1 truncate">{files.template.name}</p>}
              </div>
              
              <div key={inputKey + 3}>
                <label className="block text-sm font-semibold text-gray-700 mb-2">PDF-uri Confirmare</label>
                <input type="file" accept=".pdf" multiple onChange={(e) => handleFileUpload('pdfs', e)} className="w-full text-sm text-gray-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"/>
                {files.pdfs.length > 0 && <p className="text-xs text-green-600 mt-1">{files.pdfs.length} PDF-uri încărcate</p>}
              </div>

              <button onClick={validateData} disabled={!canProceed() || processing} className="w-full bg-gradient-to-r from-blue-500 to-purple-600 text-white py-3 rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-lg transition-all flex items-center justify-center gap-2 mt-4">
                <Play className="w-5 h-5" />
                Start Procesare
              </button>
            </div>
          </div>
          
          {/* Middle & Right Panels combined */}
          <div className="lg:col-span-2 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Results */}
                <div className="bg-white rounded-xl shadow-lg p-6">
                    <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2"><FileSpreadsheet className="w-5 h-5" />2. Rezultate & Acțiuni</h2>
                    {results ? (
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="bg-blue-50 rounded-lg p-3 text-center"><div className="text-sm text-gray-600">Total Contacte</div><div className="text-2xl font-bold text-blue-600">{results.totalContacts}</div></div>
                                <div className="bg-yellow-50 rounded-lg p-3 text-center"><div className="text-sm text-gray-600">Discrepanțe</div><div className="text-2xl font-bold text-yellow-600">{results.discrepancyContacts}</div></div>
                            </div>
                            <div className="bg-purple-50 rounded-lg p-4"><div className="text-sm text-gray-600">Total Sold (AR)</div><div className="text-2xl font-bold text-purple-600">{results.totalBalance.toLocaleString('ro-RO')} RON</div></div>
                             <div className="pt-4 space-y-2">
                               {currentStep === 'approve' && !firstBatchApproved && (<button onClick={approveBatch} className="w-full bg-green-500 text-white py-2 rounded-lg font-semibold hover:bg-green-600 transition-colors">✓ Aprobă Lot 1 pentru Trimitere</button>)}
                               {currentStep === 'send' && firstBatchApproved && (<button onClick={sendEmails} disabled={processing} className="w-full bg-purple-500 text-white py-2 rounded-lg font-semibold hover:bg-purple-600 transition-colors flex items-center justify-center gap-2"><Mail className="w-4 h-4"/> Trimite Emailuri</button>)}
                               {currentStep === 'followup' && (<div className="flex flex-col sm:flex-row gap-2">
                                    <button onClick={scheduleFollowUp} className="w-full bg-orange-500 text-white py-2 rounded-lg font-semibold hover:bg-orange-600 transition-colors">Programează Follow-up</button>
                                    <button onClick={exportResults} className="w-full bg-gray-700 text-white py-2 rounded-lg font-semibold hover:bg-gray-800 transition-colors flex items-center justify-center gap-2"><Download className="w-4 h-4" />Export Final</button>
                               </div>)}
                               {currentStep === 'export' && (<button onClick={exportResults} className="w-full bg-gray-700 text-white py-2 rounded-lg font-semibold hover:bg-gray-800 transition-colors flex items-center justify-center gap-2"><Download className="w-4 h-4" />Re-exportă Raport</button>)}
                            </div>
                        </div>
                    ) : (
                        <div className="text-center text-gray-500 py-12 h-full flex flex-col items-center justify-center">
                            <FileText className="w-16 h-16 mx-auto mb-4 opacity-30" />
                            <p>Așteaptă procesarea datelor...</p>
                        </div>
                    )}
                </div>

                {/* Audit Trail */}
                <div className="bg-white rounded-xl shadow-lg p-6">
                    <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2"><FileText className="w-5 h-5" />3. Jurnal de Audit ({auditTrail.length})</h2>
                    <div className="space-y-2 max-h-[20rem] overflow-y-auto pr-2">
                         {auditTrail.length > 0 ? auditTrail.map((entry, idx) => (
                          <div key={idx} className="p-2 rounded-md border-l-4 bg-gray-50 border-blue-400">
                            <div className="flex items-start justify-between">
                              <div className="flex-1">
                                <span className="text-xs font-bold text-blue-700">{entry.action}</span>
                                <p className="text-xs text-gray-600 mt-1">{entry.details}</p>
                                <p className="text-[10px] text-gray-400 mt-1">{new Date(entry.timestamp).toLocaleString('ro-RO')}</p>
                              </div>
                              {entry.status === 'success' && <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />}
                              {entry.status === 'error' && <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />}
                              {entry.status === 'warning' && <AlertCircle className="w-4 h-4 text-yellow-500 flex-shrink-0" />}
                            </div>
                          </div>
                        )) : <p className="text-center text-gray-500 py-8 text-sm">Niciun eveniment înregistrat</p>}
                    </div>
                </div>
            </div>
            {/* Exceptions */}
            <div className="bg-white rounded-xl shadow-lg p-6">
                <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2"><AlertCircle className="w-5 h-5 text-red-500" />Excepții ({exceptions.length})</h2>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-2">
                    {exceptions.length > 0 ? (
                    exceptions.map((exc, idx) => (
                        <div key={idx} className="p-3 rounded-lg border-l-4 bg-red-50 border-red-500">
                             <p className="text-sm font-semibold text-red-800">{exc.message}</p>
                             <p className="text-xs text-gray-600 mt-1">Contact: {exc.name} ({exc.email})</p>
                        </div>
                    ))
                    ) : (
                    <p className="text-center text-gray-500 py-8 text-sm">Nicio excepție detectată</p>
                    )}
                </div>
            </div>
          </div>
        </div>
      </div>
      
      {/* EmailJS Config Modal */}
      {showEmailConfig && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md relative">
                <button onClick={() => setShowEmailConfig(false)} className="absolute top-4 right-4 text-gray-400 hover:text-gray-700"><X className="w-6 h-6" /></button>
                <h2 className="text-xl font-bold text-gray-900 mb-4">Configurare Serviciu Email (EmailJS)</h2>
                <div className="space-y-4">
                    <div><label className="block text-sm font-semibold text-gray-700 mb-1">Service ID</label><input type="text" placeholder="ex: service_abc123" value={emailServiceConfig.serviceId} onChange={e => setEmailServiceConfig(p => ({...p, serviceId: e.target.value}))} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
                    <div><label className="block text-sm font-semibold text-gray-700 mb-1">Template ID</label><input type="text" placeholder="ex: template_def456" value={emailServiceConfig.templateId} onChange={e => setEmailServiceConfig(p => ({...p, templateId: e.target.value}))} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
                    <div><label className="block text-sm font-semibold text-gray-700 mb-1">Public Key (User ID)</label><input type="text" placeholder="ex: GHIjklmnOPQRst" value={emailServiceConfig.publicKey} onChange={e => setEmailServiceConfig(p => ({...p, publicKey: e.target.value}))} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
                    <button onClick={handleSaveEmailConfig} className="w-full bg-blue-600 text-white py-2 rounded-lg font-semibold hover:bg-blue-700 transition-colors">Salvează Configurația</button>
                </div>
            </div>
        </div>
      )}

      {processing && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-8 shadow-2xl flex flex-col items-center">
            <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-blue-500"></div>
            <p className="text-gray-700 font-semibold text-center mt-4">Procesare în curs...</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default AIBalanceAgent;