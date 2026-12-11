
import { useState, useEffect } from "react";
import { Printer, Save, Trash, Eye, RefreshCw, X } from "lucide-react";
import { useOutletContext } from "react-router-dom";
import { supabaseAPI } from "../../db/supabaseAPI";

const incrementInvoiceNo = (invNo) => {
  if (!invNo) return 'INV-1001';
  const match = String(invNo).match(/^(.*?)(\d+)$/);
  if (!match) {
    return String(invNo) + "-1";
  }
  const prefix = match[1];
  const numberStr = match[2];
  const nextNumber = parseInt(numberStr, 10) + 1;
  const paddedNumber = String(nextNumber).padStart(numberStr.length, '0');
  return prefix + paddedNumber;
};

const getNextInvoiceSequence = (settingNo, existingInvoices = [], existingSolderingJobs = []) => {
  const defaultBase = settingNo || 'INV-1001';

  let highestNum = -1;
  let highestStr = defaultBase;

  const checkItem = (invNumStr) => {
    if (invNumStr) {
      const match = String(invNumStr).match(/^(.*?)(\d+)$/);
      if (match) {
        const num = parseInt(match[2], 10);
        if (num > highestNum) {
          highestNum = num;
          highestStr = invNumStr;
        }
      }
    }
  };

  (existingInvoices || []).forEach(inv => checkItem(inv.invoiceNumber || inv.invoiceNo || inv.invoice_no));
  (existingSolderingJobs || []).forEach(job => checkItem(job.invoiceNumber || job.invoiceNo || job.invoice_number || job.receiptNo));

  if (highestNum === -1) {
    return defaultBase;
  }

  const nextFromDb = incrementInvoiceNo(highestStr);

  const matchSetting = String(defaultBase).match(/^(.*?)(\d+)$/);
  if (matchSetting) {
    const settingNum = parseInt(matchSetting[2], 10);
    if (settingNum > highestNum + 1) {
      return defaultBase;
    }
  }

  return nextFromDb;
};

const calculateItemAmount = (netWeight, wastagePct, rate, makingCharges, stoneWeight = 0) => {
  const nw = Number(netWeight) || 0;
  const wp = Number(wastagePct) || 0;
  const r = Number(rate) || 0;
  const mc = Number(makingCharges) || 0;
  const sw = Number(stoneWeight) || 0;

  const grossWeight = Math.max(0, nw * (1 + wp / 100) - sw);
  const amt = (grossWeight * r) + mc;
  return Math.round(amt * 100) / 100;
};

const Invoice = () => {
  const outletContext = useOutletContext();
  const isAdmin = true;
  const [activeTab, setActiveTab] = useState("generator"); // "generator" or "history"
  const [customers, setCustomers] = useState([]);
  const [liveGoldRate, setLiveGoldRate] = useState(0);
  
  // History tab states
  const [invoices, setInvoices] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState("");

  // Customer dropdown autocomplete state
  const [custSearch, setCustSearch] = useState("");
  const [showCustDropdown, setShowCustDropdown] = useState(false);

  const [showPreview, setShowPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showPhotoManager, setShowPhotoManager] = useState(false);
  const [photoManagerInvoice, setPhotoManagerInvoice] = useState(null);
  const [deletingPhotoIndex, setDeletingPhotoIndex] = useState(null);
  const [photoManagerMessage, setPhotoManagerMessage] = useState(null);

  useEffect(() => {
    if (!showPhotoManager) {
      setDeletingPhotoIndex(null);
      setPhotoManagerMessage(null);
    }
  }, [showPhotoManager]);

  const [paperSize, setPaperSize] = useState("A4");

  const [invoiceData, setInvoiceData] = useState({
    id: null,
    invoiceNo: "",
    date: new Date().toISOString().split("T")[0],
    customerId: null,
    consignee: "",
    items: [
      {
        description: "",
        hsnCode: "",
        netWeight: "",
        wastagePct: "",
        stoneWeight: "",
        rate: 0,
        makingCharges: "",
        amount: 0,
      },
    ],
    cgstRate: 1.5,
    sgstRate: 1.5,
    oldGoldWeight: "",
    oldGoldRate: "",
    oldGoldAmount: 0,
    otherCharges: "",
    productPhoto: null
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const api = supabaseAPI;
      // Load customers safely
      let custRes = [];
      try {
        if (api?.getAllCustomers) custRes = await api.getAllCustomers();
      } catch (e) {
        console.error("Error loading customers:", e);
      }
      if (Array.isArray(custRes)) setCustomers(custRes);

      // Load settings, invoices, and soldering jobs safely
      let settingsRes = null;
      let invRes = [];
      let soldRes = [];

      try {
        if (api?.getOrganizationSettings) settingsRes = await api.getOrganizationSettings();
      } catch (e) { console.error("Error loading org settings:", e); }

      try {
        if (api?.getAllInvoices) invRes = await api.getAllInvoices();
      } catch (e) { console.error("Error loading invoices:", e); }

      try {
        if (api?.getAllSolderingJobs) soldRes = await api.getAllSolderingJobs();
      } catch (e) { console.error("Error loading soldering jobs:", e); }

      if (Array.isArray(invRes)) setInvoices(invRes);
      const settingNo = settingsRes?.next_invoice_number || 'INV-1001';
      const nextSeqNo = getNextInvoiceSequence(settingNo, Array.isArray(invRes) ? invRes : [], Array.isArray(soldRes) ? soldRes : []);
      setInvoiceData(prev => ({ ...prev, invoiceNo: nextSeqNo }));

      // Load live gold rates (22K)
      try {
        const ratesRes = api?.getMetalRates ? await api.getMetalRates() : null;
        if (ratesRes?.success && ratesRes.metal_rates?.length > 0) {
          const rate = parseFloat(ratesRes.metal_rates[0].gold_rate) || 0;
          setLiveGoldRate(rate);
          
          setInvoiceData(prev => {
            if (!prev.items || prev.items.length === 0) return prev;
            const newItems = [...prev.items];
            newItems[0].rate = rate;
            newItems[0].amount = calculateItemAmount(
              newItems[0].netWeight,
              newItems[0].wastagePct,
              rate,
              newItems[0].makingCharges,
              newItems[0].stoneWeight
            );
            return { ...prev, items: newItems };
          });
        }
      } catch (e) { console.error("Error loading gold rates:", e); }
    } catch (error) {
      console.error("Error loading billing data:", error);
    }
  };

  const loadInvoicesHistory = async () => {
    try {
      setHistoryLoading(true);
      const api = supabaseAPI;
      const res = api?.getAllInvoices ? await api.getAllInvoices() : [];
      if (Array.isArray(res)) setInvoices(res);
      else setInvoices([]);
    } catch (error) {
      console.error("Error loading invoice history:", error);
      setInvoices([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleClosePreview = async () => {
    setShowPreview(false);
    if (!invoiceData.id) {
      const api = supabaseAPI;
      const freshInvoices = (api?.getAllInvoices ? await api.getAllInvoices() : null) || (Array.isArray(invoices) ? invoices : []);
      const freshSoldering = api?.getAllSolderingJobs ? await api.getAllSolderingJobs() : [];
      const settingsRes = api?.getOrganizationSettings ? await api.getOrganizationSettings() : null;
      const nextSeqNo = getNextInvoiceSequence(settingsRes?.next_invoice_number, freshInvoices, freshSoldering);
      setInvoiceData({
        id: null,
        invoiceNo: nextSeqNo,
        date: new Date().toISOString().split("T")[0],
        customerId: null,
        consignee: "",
        items: [
          {
            description: "",
            hsnCode: "",
            netWeight: "",
            wastagePct: "",
            stoneWeight: "",
            rate: liveGoldRate || 0,
            makingCharges: "",
            amount: 0,
          },
        ],
        cgstRate: 1.5,
        sgstRate: 1.5,
        oldGoldWeight: "",
        oldGoldRate: "",
        oldGoldAmount: 0,
        otherCharges: "",
        productPhoto: null
      });
      setCustSearch("");
    }
  };

  const handleReloadSequence = async () => {
    try {
      const api = supabaseAPI;
      const [settingsRes, invRes, soldRes] = await Promise.all([
        api?.getOrganizationSettings ? api.getOrganizationSettings() : Promise.resolve(null),
        api?.getAllInvoices ? api.getAllInvoices() : Promise.resolve([]),
        api?.getAllSolderingJobs ? api.getAllSolderingJobs() : Promise.resolve([])
      ]);
      const nextSeqNo = getNextInvoiceSequence(settingsRes?.next_invoice_number, invRes || invoices, soldRes || []);
      setInvoiceData(prev => ({ ...prev, invoiceNo: nextSeqNo }));
    } catch (err) {
      console.error(err);
    }
  };

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    if (tab === "history") {
      loadInvoicesHistory();
    }
  };

  const calculateSubTotal = () => {
    const itemsTotal = invoiceData.items.reduce((total, item) => total + Number(item.amount), 0);
    return itemsTotal + (Number(invoiceData.otherCharges) || 0);
  };

  const calculateTax = (subTotal, rate) => {
    return (subTotal * rate) / 100;
  };

  const calculateGrandTotal = () => {
    const subTotal = calculateSubTotal();
    const cgstAmount = calculateTax(subTotal, invoiceData.cgstRate);
    const sgstAmount = calculateTax(subTotal, invoiceData.sgstRate);
    return subTotal + cgstAmount + sgstAmount;
  };

  const calculateFinalAmount = () => {
    const grand = calculateGrandTotal();
    const oldGoldVal = Number(invoiceData.oldGoldWeight || 0) * Number(invoiceData.oldGoldRate || 0);
    return Math.max(0, Math.round(grand - oldGoldVal));
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setInvoiceData((prev) => {
      let nextState = { ...prev, [name]: value };
      
      // Calculate old gold amount if weight or rate changes
      if (name === "oldGoldWeight" || name === "oldGoldRate") {
        const wt = name === "oldGoldWeight" ? value : prev.oldGoldWeight;
        const rt = name === "oldGoldRate" ? value : prev.oldGoldRate;
        nextState.oldGoldAmount = Math.round((Number(wt) || 0) * (Number(rt) || 0) * 100) / 100;
      }
      
      return nextState;
    });
  };

  const handlePhotoUploadForInvoice = async (invoiceId, file) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setPhotoManagerMessage({ text: "Image size must be less than 2MB.", type: "error" });
      setTimeout(() => setPhotoManagerMessage(null), 4000);
      return;
    }

    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64Photo = reader.result;
      try {
        const invoice = invoices.find(inv => inv.id === invoiceId);
        let photos = [];
        if (invoice && invoice.productPhoto) {
          photos = parseInvoicePhotos(invoice.productPhoto);
        }
        
        photos.push(base64Photo);
        const stringified = JSON.stringify(photos);

        const api = supabaseAPI;
        if (api?.updateInvoicePhoto) {
          await api.updateInvoicePhoto(invoiceId, stringified);
        }
        
        // Update local invoices state so the list immediately shows the thumbnail
        setInvoices(prev => prev.map(inv => {
          if (inv.id === invoiceId) {
            return { ...inv, productPhoto: stringified };
          }
          return inv;
        }));

        // If preview modal is open for this invoice, update modal state
        setInvoiceData(prev => {
          if (prev.id === invoiceId) {
            return { ...prev, productPhoto: stringified };
          }
          return prev;
        });

        // If photo manager is open, update its state
        setPhotoManagerInvoice(prev => {
          if (prev && prev.id === invoiceId) {
            return { ...prev, productPhoto: stringified };
          }
          return prev;
        });

        setPhotoManagerMessage({ text: "Product photo added successfully!", type: "success" });
        setTimeout(() => setPhotoManagerMessage(null), 3000);
      } catch (err) {
        console.error(err);
        setPhotoManagerMessage({ text: "Failed to save product photo.", type: "error" });
        setTimeout(() => setPhotoManagerMessage(null), 3000);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePhotoDeleteForInvoice = async (invoiceId, indexToDelete) => {
    try {
      const invoice = invoices.find(inv => inv.id === invoiceId);
      let photos = [];
      if (invoice && invoice.productPhoto) {
        photos = parseInvoicePhotos(invoice.productPhoto);
      }

      photos.splice(indexToDelete, 1);
      const stringified = photos.length > 0 ? JSON.stringify(photos) : null;

      const api = supabaseAPI;
      if (api?.updateInvoicePhoto) {
        await api.updateInvoicePhoto(invoiceId, stringified);
      }
      
      setInvoices(prev => prev.map(inv => {
        if (inv.id === invoiceId) {
          return { ...inv, productPhoto: stringified };
        }
        return inv;
      }));

      setInvoiceData(prev => {
        if (prev.id === invoiceId) {
          return { ...prev, productPhoto: stringified };
        }
        return prev;
      });

      setPhotoManagerInvoice(prev => {
        if (prev && prev.id === invoiceId) {
          return { ...prev, productPhoto: stringified };
        }
        return prev;
      });

      setPhotoManagerMessage({ text: "Product photo deleted successfully!", type: "success" });
      setTimeout(() => setPhotoManagerMessage(null), 3000);
    } catch (err) {
      console.error(err);
      setPhotoManagerMessage({ text: "Failed to delete product photo.", type: "error" });
      setTimeout(() => setPhotoManagerMessage(null), 3000);
    }
  };

  const parseInvoicePhotos = (productPhotoStr) => {
    if (!productPhotoStr) return [];
    if (Array.isArray(productPhotoStr)) return productPhotoStr;
    if (typeof productPhotoStr !== 'string') return [];
    try {
      if (productPhotoStr.startsWith('[')) {
        const parsed = JSON.parse(productPhotoStr);
        return Array.isArray(parsed) ? parsed : [productPhotoStr];
      }
      return [productPhotoStr];
    } catch (e) {
      return [productPhotoStr];
    }
  };

  const handleDownloadPhoto = (photoBase64, index, invoiceNo) => {
    const link = document.createElement('a');
    link.href = photoBase64;
    link.download = `invoice_${invoiceNo || 'INV'}_photo_${index + 1}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleItemChange = (index, field, value) => {
    const newItems = [...invoiceData.items];
    newItems[index][field] = value;

    // Calculate amount dynamically
    const item = newItems[index];
    newItems[index].amount = calculateItemAmount(
      item.netWeight,
      item.wastagePct,
      item.rate,
      item.makingCharges,
      item.stoneWeight
    );

    setInvoiceData((prev) => ({ ...prev, items: newItems }));
  };

  const handleAddItem = () => {
    setInvoiceData((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          description: "Gold Ornament",
          hsnCode: "7113",
          netWeight: 0,
          wastagePct: 0,
          stoneWeight: 0,
          rate: liveGoldRate || 6500,
          makingCharges: 0,
          amount: 0,
        },
      ],
    }));
  };

  const handleRemoveItem = (index) => {
    if (invoiceData.items.length > 1) {
      const newItems = [...invoiceData.items];
      newItems.splice(index, 1);
      setInvoiceData((prev) => ({ ...prev, items: newItems }));
    }
  };

  const handleSelectCustomer = (c) => {
    setInvoiceData(prev => ({
      ...prev,
      customerId: c.id,
      consignee: `${c.title} ${c.name} ${c.surname}`
    }));
    setCustSearch(`${c.title} ${c.name} ${c.surname}`);
    setShowCustDropdown(false);
  };

  const handleSaveInvoice = async () => {
    if (!invoiceData.invoiceNo || !invoiceData.consignee || invoiceData.items.length === 0) {
      alert("Please enter invoice number, select a customer, and add at least one item.");
      return;
    }

    try {
      setSubmitting(true);
      const subTotal = calculateSubTotal();
      const cgstVal = calculateTax(subTotal, invoiceData.cgstRate);
      const sgstVal = calculateTax(subTotal, invoiceData.sgstRate);
      const grand = calculateGrandTotal();
      const finalAmt = calculateFinalAmount();

      const payload = {
        invoiceNo: invoiceData.invoiceNo,
        date: invoiceData.date,
        customerId: invoiceData.customerId,
        customerName: invoiceData.consignee,
        subtotal: subTotal,
        cgstRate: invoiceData.cgstRate,
        cgstAmount: cgstVal,
        sgstRate: invoiceData.sgstRate,
        sgstAmount: sgstVal,
        oldGoldWeight: parseFloat(invoiceData.oldGoldWeight) || 0,
        oldGoldAmount: parseFloat(invoiceData.oldGoldAmount) || 0,
        grandTotal: grand,
        finalAmount: finalAmt,
        otherCharges: parseFloat(invoiceData.otherCharges) || 0,
        productPhoto: invoiceData.productPhoto || null,
        items: invoiceData.items.map(item => ({
          description: item.description,
          hsnCode: item.hsnCode,
          netWeight: parseFloat(item.netWeight) || 0,
          wastagePct: parseFloat(item.wastagePct) || 0,
          stoneWeight: parseFloat(item.stoneWeight) || 0,
          makingCharges: parseFloat(item.makingCharges) || 0,
          ratePerGram: parseFloat(item.rate) || 0,
          amount: parseFloat(item.amount) || 0
        }))
      };

      const api = supabaseAPI;
      const res = api?.saveInvoice ? await api.saveInvoice(payload) : null;
      if (res?.id) {
        const actualInvoiceNo = res.invoiceNo || payload.invoiceNo;
        // Increment and update the next invoice number in settings
        const nextNo = incrementInvoiceNo(actualInvoiceNo);
        if (api?.updateOrganizationSettings) {
          try {
            await api.updateOrganizationSettings(nextNo);
          } catch (seqErr) {
            console.warn("Could not update next invoice sequence setting:", seqErr);
          }
        }

        const savedObj = { ...payload, id: res.id, invoiceNo: actualInvoiceNo, invoiceNumber: actualInvoiceNo };
        setInvoices(prev => (Array.isArray(prev) ? [savedObj, ...prev] : [savedObj]));
        setInvoiceData(prev => ({ ...prev, invoiceNo: actualInvoiceNo }));

        alert(`Invoice (${actualInvoiceNo}) saved to database successfully!`);
        setShowPreview(true);
      }
    } catch (error) {
      console.error("Error saving invoice:", error);
      alert(`Failed to save invoice: ${error?.message || "Please try again."}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDeleteInvoice = async (id) => {
    if (window.confirm("Are you sure you want to delete this invoice permanently?")) {
      try {
        const api = supabaseAPI;
        if (api?.deleteInvoice) {
          await api.deleteInvoice(id);
        }
        setInvoices(prev => (Array.isArray(prev) ? prev.filter(inv => inv.id !== id) : []));
      } catch (error) {
        console.error(error);
        alert("Failed to delete invoice.");
      }
    }
  };

  const handleLoadInvoiceDetails = async (id) => {
    try {
      const api = supabaseAPI;
      const res = api?.getInvoiceById ? await api.getInvoiceById(id) : null;
      if (res) {
        // Map back to input model
        setInvoiceData({
          invoiceNo: res.invoiceNo || res.invoice_no || '',
          date: res.date || new Date().toISOString().split("T")[0],
          customerId: res.customerId || res.customer_id || null,
          consignee: res.customerName || res.customer_name || '',
          items: (res.items || []).map(i => ({
            description: i.description || 'Gold Ornament',
            hsnCode: i.hsnCode || i.hsn_code || '7113',
            netWeight: parseFloat(i.netWeight || i.net_weight || 0),
            wastagePct: parseFloat(i.wastagePct || i.wastage_pct || 0),
            stoneWeight: parseFloat(i.stoneWeight || i.stone_weight || 0),
            rate: parseFloat(i.ratePerGram || i.rate_per_gram || i.rate || 0),
            makingCharges: parseFloat(i.makingCharges || i.making_charges || 0),
            amount: parseFloat(i.amount || 0)
          })),
          cgstRate: parseFloat(res.cgstRate || res.cgst_rate || 1.5),
          sgstRate: parseFloat(res.sgstRate || res.sgst_rate || 1.5),
          oldGoldWeight: parseFloat(res.oldGoldWeight || res.old_gold_weight || 0),
          oldGoldRate: parseFloat(res.oldGoldRate || (res.oldGoldWeight > 0 ? res.oldGoldAmount / res.oldGoldWeight : 0)),
          oldGoldAmount: parseFloat(res.oldGoldAmount || res.old_gold_amount || 0),
          otherCharges: parseFloat(res.otherCharges || res.other_charges || 0),
          productPhoto: res.productPhoto || res.product_photo || null,
          id: res.id
        });
        setShowPreview(true);
      }
    } catch (error) {
      console.error(error);
      alert("Failed to load invoice details.");
    }
  };

  // Convert number to words for amount
  const convertToWords = (num) => {
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
      'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const numString = num.toString();
    const decimalParts = numString.split('.');
    const rupees = parseInt(decimalParts[0]);
    const paise = decimalParts.length > 1 ? parseInt(decimalParts[1].substring(0, 2).padEnd(2, '0')) : 0;

    if (rupees === 0) return paise > 0 ? `Paise ${convertToWords(paise)} Only` : 'Zero Only';

    function convertNumberToWords(num) {
      if (num === 0) return '';
      if (num < 20) return ones[num];
      if (num < 100) return tens[Math.floor(num / 10)] + (num % 10 !== 0 ? ' ' + ones[num % 10] : '');
      if (num < 1000) return ones[Math.floor(num / 100)] + ' Hundred' + (num % 100 !== 0 ? ' ' + convertNumberToWords(num % 100) : '');
      if (num < 100000) return convertNumberToWords(Math.floor(num / 1000)) + ' Thousand' + (num % 1000 !== 0 ? ' ' + convertNumberToWords(num % 1000) : '');
      if (num < 10000000) return convertNumberToWords(Math.floor(num / 100000)) + ' Lakh' + (num % 100000 !== 0 ? ' ' + convertNumberToWords(num % 100000) : '');
      return convertNumberToWords(Math.floor(num / 10000000)) + ' Crore' + (num % 10000000 !== 0 ? ' ' + convertNumberToWords(num % 10000000) : '');
    }

    let result = `Rupees ${convertNumberToWords(rupees)}`;
    if (paise > 0) {
      result += ` and Paise ${convertNumberToWords(paise)}`;
    }
    return result + ' Only';
  };

  const filteredHistory = (invoices || []).filter(inv => {
    if (!inv) return false;
    const q = (historySearch || '').toLowerCase().trim();
    const invNo = String(inv.invoiceNo || inv.invoiceNumber || '').toLowerCase();
    const custName = String(inv.customerName || inv.consignee || '').toLowerCase();
    return invNo.includes(q) || custName.includes(q);
  });

  const filteredCustomers = (customers || []).filter(c => {
    if (!c) return false;
    const q = (custSearch || '').toLowerCase().trim();
    const nameStr = `${c.title || ''} ${c.name || ''} ${c.surname || ''} ${c.mobile || ''}`.toLowerCase();
    return nameStr.includes(q);
  });

  const subTotal = calculateSubTotal();
  const cgstAmount = calculateTax(subTotal, invoiceData.cgstRate);
  const sgstAmount = calculateTax(subTotal, invoiceData.sgstRate);
  const grandTotal = calculateGrandTotal();
  const finalAmount = calculateFinalAmount();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Tabs */}
      <div style={{ display: 'flex', gap: 12, borderBottom: '1px solid var(--border-subtle)', paddingBottom: 10 }}>
        <button
          onClick={() => handleTabChange("generator")}
          className={`btn-secondary ${activeTab === "generator" ? "active" : ""}`}
          style={{ background: activeTab === "generator" ? "rgba(251,191,36,0.12)" : "transparent", color: activeTab === "generator" ? "var(--gold-300)" : "" }}
        >
          🧾 Create Invoice
        </button>
        <button
          onClick={() => handleTabChange("history")}
          className={`btn-secondary ${activeTab === "history" ? "active" : ""}`}
          style={{ background: activeTab === "history" ? "rgba(251,191,36,0.12)" : "transparent", color: activeTab === "history" ? "var(--gold-300)" : "" }}
        >
          📂 Past Invoices Log
        </button>
      </div>

      {activeTab === "generator" ? (
        <div className="card" style={{ maxWidth: 960, margin: '0 auto', width: '100%' }}>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 24 }}>
            <div style={{
              width: 38, height: 38, background: 'linear-gradient(135deg, #fbbf24, #d97706)',
              borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18
            }}>🧾</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)' }}>Tax Invoice Generator</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>GST TAX INVOICE — M.S. GOLD SMITH</div>
            </div>
            <button className="btn-secondary" style={{ padding: '6px 12px', fontSize: 12 }} onClick={handleReloadSequence}>
              ⟲ Load Sequence No
            </button>
          </div>

          {/* Form details */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
            <div>
              <label className="form-label">Invoice Number</label>
              <input type="text" name="invoiceNo" value={invoiceData.invoiceNo}
                onChange={handleInputChange} className="form-input" data-no-titlecase="true" required />
            </div>
            <div>
              <label className="form-label">Date</label>
              <input type="date" name="date" value={invoiceData.date}
                onChange={handleInputChange} className="form-input" required />
            </div>
          </div>

          <div style={{ marginBottom: 20, position: 'relative' }}>
            <label className="form-label">Select Customer (Autocomplete Search) *</label>
            <input
              type="text"
              className="form-input"
              value={custSearch}
              onFocus={() => setShowCustDropdown(true)}
              onChange={e => {
                setCustSearch(e.target.value);
                setShowCustDropdown(true);
                setInvoiceData(prev => ({ ...prev, consignee: e.target.value, customerId: null }));
              }}
              placeholder="Type customer name or mobile number..."
              required
            />
            {showCustDropdown && filteredCustomers.length > 0 && (
              <div style={{
                position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 10,
                background: 'var(--bg-elevated)', border: '1px solid var(--border-default)',
                borderRadius: 8, overflow: 'hidden', maxHeight: 200, overflowY: 'auto',
                boxShadow: '0 8px 16px rgba(146, 64, 14, 0.15)'
              }}>
                {filteredCustomers.map(c => (
                  <div
                    key={c.id}
                    onClick={() => handleSelectCustomer(c)}
                    style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-subtle)', cursor: 'pointer', hover: 'var(--bg-hover)' }}
                    className="cust-dropdown-item"
                  >
                    <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)' }}>{c.title} {c.name} {c.surname}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Mobile: {c.mobile} | City: {c.city}</div>
                  </div>
                ))}
              </div>
            )}
            {showCustDropdown && (
              <div style={{ position: 'fixed', inset: 0, zIndex: 5 }} onClick={() => setShowCustDropdown(false)} />
            )}
          </div>

          {/* Items Section */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <label className="form-label" style={{ margin: 0 }}>Invoice Items (Purity, Weight, Wastage, Charges)</label>
              <button onClick={handleAddItem} className="btn-primary" style={{ padding: '6px 14px', fontSize: 12 }}>
                + Add Item
              </button>
            </div>
            
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 700 }}>
                <thead>
                  <tr style={{ background: 'var(--bg-elevated)' }}>
                    {['#', 'Ornaments Description', 'HSN', 'Net Wt (g)', 'Wastage %', 'Stone Wt (g)', 'Gross Wt', 'Rate/g', 'Making (₹)', 'Amount', ''].map(h => (
                      <th key={h} style={{
                        padding: '8px 10px', textAlign: 'left', fontSize: 9,
                        fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase',
                        color: 'var(--text-muted)', borderBottom: '1px solid var(--border-default)',
                      }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {invoiceData.items.map((item, index) => {
                    const gross = Math.max(0, item.netWeight * (1 + item.wastagePct / 100) - (Number(item.stoneWeight) || 0));
                    return (
                      <tr key={index} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-muted)' }}>{index + 1}</td>
                        <td style={{ padding: '4px 6px' }}>
                          <input type="text" value={item.description}
                            onChange={e => handleItemChange(index, 'description', e.target.value)}
                            className="form-input" style={{ padding: '6px 10px', fontSize: 12 }} />
                        </td>
                        <td style={{ padding: '4px 6px' }}>
                          <input type="text" value={item.hsnCode}
                            onChange={e => handleItemChange(index, 'hsnCode', e.target.value)}
                            className="form-input" data-no-titlecase="true" style={{ padding: '6px 10px', fontSize: 12, width: 60 }} />
                        </td>
                        <td style={{ padding: '4px 6px' }}>
                          <input type="text" value={item.netWeight}
                            onChange={e => {
                              const val = e.target.value;
                              if (val === '' || /^[0-9]*\.?[0-9]*$/.test(val)) {
                                handleItemChange(index, 'netWeight', val);
                              }
                            }}
                            className="form-input" style={{ padding: '6px 10px', fontSize: 12, width: 75 }} />
                        </td>
                        <td style={{ padding: '4px 6px' }}>
                          <input type="text" value={item.wastagePct}
                            onChange={e => {
                              const val = e.target.value;
                              if (val === '' || /^[0-9]*\.?[0-9]*$/.test(val)) {
                                handleItemChange(index, 'wastagePct', val);
                              }
                            }}
                            className="form-input" style={{ padding: '6px 10px', fontSize: 12, width: 65 }} />
                        </td>
                        <td style={{ padding: '4px 6px' }}>
                          <input type="text" value={item.stoneWeight !== undefined ? item.stoneWeight : ''}
                            onChange={e => {
                              const val = e.target.value;
                              if (val === '' || /^[0-9]*\.?[0-9]*$/.test(val)) {
                                handleItemChange(index, 'stoneWeight', val);
                              }
                            }}
                            className="form-input" style={{ padding: '6px 10px', fontSize: 12, width: 70 }} />
                        </td>
                        <td style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-secondary)' }}>
                          {gross.toFixed(3)}g
                        </td>
                        <td style={{ padding: '4px 6px' }}>
                          <input type="text" value={item.rate}
                            onChange={e => {
                              const val = e.target.value;
                              if (val === '' || /^[0-9]*\.?[0-9]*$/.test(val)) {
                                handleItemChange(index, 'rate', val);
                              }
                            }}
                            className="form-input" style={{ padding: '6px 10px', fontSize: 12, width: 85 }} />
                        </td>
                        <td style={{ padding: '4px 6px' }}>
                          <input type="text" value={item.makingCharges}
                            onChange={e => {
                              const val = e.target.value;
                              if (val === '' || /^[0-9]*\.?[0-9]*$/.test(val)) {
                                handleItemChange(index, 'makingCharges', val);
                              }
                            }}
                            className="form-input" style={{ padding: '6px 10px', fontSize: 12, width: 75 }} />
                        </td>
                        <td style={{ padding: '8px 10px', fontSize: 12, fontWeight: 700, color: 'var(--gold-300)' }}>
                          ₹{Number(item.amount).toLocaleString('en-IN')}
                        </td>
                        <td style={{ padding: '4px 6px' }}>
                          <button onClick={() => handleRemoveItem(index)}
                            disabled={invoiceData.items.length === 1}
                            className="btn-danger" style={{ padding: '5px 8px', fontSize: 11 }}>✕</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Trade-ins & Totals Panel Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 20 }}>
            {/* Old Gold Buyback Card */}
            <div className="card" style={{ background: 'rgba(251,191,36,0.03)', border: '1px dashed var(--border-default)' }}>
              <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--gold-300)', textTransform: 'uppercase', marginBottom: 12 }}>
                🔄 Old Gold Exchange / Purchase (Deductions)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10, marginBottom: 10 }}>
                <div>
                  <label className="form-label">Old Gold Weight (g)</label>
                  <input
                    type="text"
                    name="oldGoldWeight"
                    value={invoiceData.oldGoldWeight}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="Weight in grams"
                  />
                </div>
                <div>
                  <label className="form-label">Valuation Rate per Gram</label>
                  <input
                    type="text"
                    name="oldGoldRate"
                    value={invoiceData.oldGoldRate}
                    onChange={handleInputChange}
                    className="form-input"
                    placeholder="Rate in ₹"
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Total Old Gold Valuation:</span>
                <span style={{ fontSize: 15, fontWeight: 700, color: '#f87171' }}>
                  - ₹{(Number(invoiceData.oldGoldAmount) || 0).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {/* Tax Rates & Invoice Totals */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <div>
                  <label className="form-label">CGST Rate (%)</label>
                  <input type="number" name="cgstRate" value={invoiceData.cgstRate}
                    onChange={handleInputChange} className="form-input" step="0.01" />
                </div>
                <div>
                  <label className="form-label">SGST Rate (%)</label>
                  <input type="number" name="sgstRate" value={invoiceData.sgstRate}
                    onChange={handleInputChange} className="form-input" step="0.01" />
                </div>
                <div>
                  <label className="form-label">Other Charges (₹)</label>
                  <input type="text" name="otherCharges" value={invoiceData.otherCharges}
                    onChange={handleInputChange} className="form-input" placeholder="e.g. 100" />
                </div>
              </div>

              <div style={{ background: 'var(--bg-elevated)', borderRadius: 10, padding: 14, border: '1px solid var(--border-subtle)' }}>
                <TotalRow label="Items Subtotal" value={`₹${invoiceData.items.reduce((total, item) => total + Number(item.amount), 0).toLocaleString('en-IN')}`} />
                {Number(invoiceData.otherCharges) > 0 && (
                  <TotalRow label="Other Charges" value={`₹${Number(invoiceData.otherCharges).toLocaleString('en-IN')}`} />
                )}
                <TotalRow label="Subtotal Purchase" value={`₹${subTotal.toLocaleString('en-IN')}`} />
                <TotalRow label={`CGST (${invoiceData.cgstRate}%)`} value={`₹${cgstAmount.toFixed(2)}`} />
                <TotalRow label={`SGST (${invoiceData.sgstRate}%)`} value={`₹${sgstAmount.toFixed(2)}`} />
                <TotalRow label="Grand Purchase Total" value={`₹${grandTotal.toLocaleString('en-IN')}`} />
                {invoiceData.oldGoldAmount > 0 && (
                  <TotalRow label="Old Gold Deduction" value={`- ₹${(Number(invoiceData.oldGoldAmount) || 0).toLocaleString('en-IN')}`} />
                )}
                <div style={{ height: 1, background: 'var(--border-default)', margin: '8px 0' }} />
                <TotalRow label="Final Payable" value={`₹${finalAmount.toLocaleString('en-IN')}`} highlight />
              </div>
            </div>
          </div>



          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              onClick={handleSaveInvoice}
              className="btn-primary"
              style={{ fontSize: 13, padding: '10px 24px' }}
              disabled={submitting}
            >
              <Save size={16} /> {submitting ? "Saving Bill..." : "✓ Save Invoice & Print"}
            </button>
          </div>
        </div>
      ) : (
        /* PAST INVOICES HISTORY TAB */
        <div className="card" style={{ width: '100%' }}>
          <div className="section-header" style={{ marginBottom: 16 }}>
            <span className="section-title">Past Tax Invoices Directory</span>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{filteredHistory.length} total bills</span>
          </div>

          {/* Search History */}
          <div style={{ marginBottom: 16, position: 'relative' }}>
            <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 14, color: 'var(--text-muted)' }}>🔍</span>
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: 36 }}
              placeholder="Search past bills by Invoice No. or Customer Name..."
              value={historySearch}
              onChange={e => setHistorySearch(e.target.value)}
            />
          </div>

          {historyLoading ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 50, gap: 10 }}>
              <div className="spinner" />
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Loading invoices from database…</span>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">🧾</div>
              <div className="empty-state-text">No invoices found. Generate your first invoice to view log history.</div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Invoice No</th>
                    <th>Customer</th>
                    <th>Subtotal</th>
                    <th>Deduction (Old Gold)</th>
                    <th>Final Total</th>
                    <th>Product Photo</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map(inv => {
                    const invNo = inv.invoiceNo || inv.invoiceNumber || '—';
                    const custName = inv.customerName || inv.consignee || '—';
                    const sub = parseFloat(inv.subtotal || inv.subTotal || 0);
                    const oldGold = parseFloat(inv.oldGoldAmount || 0);
                    const finalAmt = parseFloat(inv.finalAmount || inv.grandTotal || inv.subtotal || 0);
                    return (
                      <tr key={inv.id || invNo}>
                        <td>{inv.date || '—'}</td>
                        <td>
                          <span style={{ fontFamily: 'monospace', fontWeight: 600, color: 'var(--gold-300)' }}>{invNo}</span>
                        </td>
                        <td>{custName}</td>
                        <td>₹{sub.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                        <td>
                          {oldGold > 0 ? (
                            <span style={{ color: '#f87171' }}>- ₹{oldGold.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                        <td>
                          <strong style={{ color: '#4ade80' }}>₹{finalAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                        </td>
                      <td>
                        {(() => {
                          const photosList = parseInvoicePhotos(inv.productPhoto);
                          if (photosList.length > 0) {
                            return (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <div
                                  style={{ display: 'flex', gap: 4, cursor: 'pointer' }}
                                  onClick={() => {
                                    setPhotoManagerInvoice(inv);
                                    setShowPhotoManager(true);
                                  }}
                                  title="Click to manage photos"
                                >
                                  {photosList.slice(0, 3).map((p, idx) => (
                                    <img
                                      key={idx}
                                      src={p}
                                      alt={`product-${idx}`}
                                      style={{
                                        width: 28,
                                        height: 28,
                                        objectFit: 'cover',
                                        borderRadius: 4,
                                        border: '1px solid var(--border-subtle)'
                                      }}
                                    />
                                  ))}
                                  {photosList.length > 3 && (
                                    <div style={{
                                      width: 28,
                                      height: 28,
                                      borderRadius: 4,
                                      background: 'var(--bg-elevated)',
                                      border: '1px solid var(--border-subtle)',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      fontSize: 10,
                                      fontWeight: 'bold',
                                      color: 'var(--text-secondary)'
                                    }}>
                                      +{photosList.length - 3}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '3px 6px', fontSize: 10, height: 26 }}
                                  onClick={() => {
                                    setPhotoManagerInvoice(inv);
                                    setShowPhotoManager(true);
                                  }}
                                >
                                  Manage
                                </button>
                              </div>
                            );
                          } else {
                            return (
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{
                                  padding: '4px 8px',
                                  fontSize: 10,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4
                                }}
                                onClick={() => {
                                  setPhotoManagerInvoice(inv);
                                  setShowPhotoManager(true);
                                }}
                              >
                                <span>📷 Add Photos</span>
                              </button>
                            );
                          }
                        })()}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            className="btn-secondary"
                            style={{ padding: '5px 10px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
                            onClick={() => handleLoadInvoiceDetails(inv.id)}
                          >
                            <Eye size={12} /> View/Print
                          </button>
                          {isAdmin && (
                            <button
                              className="btn-danger"
                              style={{ padding: '5px 10px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}
                              onClick={() => handleDeleteInvoice(inv.id)}
                            >
                              <Trash size={12} /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PREVIEW MODAL */}
      {showPreview && (
        <div className="modal-overlay">
          <div className="modal-box" style={{ maxWidth: paperSize === "A4" ? 840 : 595, transition: 'max-width 0.2s ease-in-out' }}>
            <div className="modal-header">
              <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span>✦ GST Tax Invoice Preview</span>
                <div style={{ display: 'flex', border: '1px solid var(--border-default)', borderRadius: 6, overflow: 'hidden' }}>
                  <button
                    type="button"
                    onClick={() => setPaperSize("A4")}
                    style={{
                      padding: '4px 10px', fontSize: 11, border: 'none', cursor: 'pointer',
                      background: paperSize === "A4" ? "var(--gold-200)" : "var(--bg-elevated)",
                      color: paperSize === "A4" ? "#000" : "var(--text-primary)",
                      fontWeight: paperSize === "A4" ? 700 : 500
                    }}
                  >
                    A4 Size
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaperSize("A5")}
                    style={{
                      padding: '4px 10px', fontSize: 11, border: 'none', cursor: 'pointer',
                      background: paperSize === "A5" ? "var(--gold-200)" : "var(--bg-elevated)",
                      color: paperSize === "A5" ? "#000" : "var(--text-primary)",
                      fontWeight: paperSize === "A5" ? 700 : 500
                    }}
                  >
                    A5 Size
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={handlePrint} className="btn-primary" style={{ padding: '6px 14px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Printer size={14} /> Print Bill
                </button>
                <button onClick={handleClosePreview} className="modal-close">✕</button>
              </div>
            </div>

            <div className="modal-body" style={{ background: '#fffdf5', color: '#0f172a', padding: paperSize === "A4" ? 36 : 24, fontFamily: 'serif' }}>
              <div id="invoice-preview" className={`paper-${paperSize.toLowerCase()}`}>
                <style dangerouslySetInnerHTML={{ __html: `
                  @media print {
                    @page {
                      size: ${paperSize === "A4" ? "A4" : "A5"};
                      margin: 0 !important;
                    }
                    body {
                      margin: 0 !important;
                      padding: 0 !important;
                      visibility: hidden;
                    }
                    #invoice-preview, #invoice-preview * {
                      visibility: visible !important;
                    }
                    #invoice-preview {
                      position: absolute !important;
                      left: 0 !important;
                      top: 0 !important;
                      width: 100% !important;
                      margin: 0 !important;
                      background: #ffffff !important;
                      z-index: 999999 !important;
                    }
                    .paper-a4 {
                      width: 100% !important;
                      min-height: 297mm !important;
                      padding: 12mm 15mm !important;
                      box-sizing: border-box !important;
                      margin: 0 auto !important;
                      font-size: 12px !important;
                      visibility: visible !important;
                    }
                    .paper-a4 * {
                      visibility: visible !important;
                    }
                    .paper-a5 {
                      width: 100% !important;
                      min-height: 210mm !important;
                      padding: 8mm 10mm !important;
                      box-sizing: border-box !important;
                      margin: 0 auto !important;
                      font-size: 9.5px !important;
                      visibility: visible !important;
                    }
                    .paper-a5 * {
                      visibility: visible !important;
                    }
                    .paper-a5 table {
                      font-size: 8.5px !important;
                    }
                    .paper-a5 th, .paper-a5 td {
                      padding: 4px 3px !important;
                    }
                    .paper-a5 .signatory-section {
                      margin-top: 20px !important;
                    }
                  }
                `}} />
                {/* Print Invoice Header */}
                <div style={{ textAlign: 'center', marginBottom: 20 }}>
                  <h2 style={{ margin: '0 0 4px 0', fontSize: 24, letterSpacing: 0.5, fontWeight: 800 }}>M S GOLD SMITH</h2>
                  <p style={{ margin: '2px 0', fontSize: 12 }}>No.37C, Chettiyakudi South Street, Nadaga Salai,</p>
                  <p style={{ margin: '2px 0', fontSize: 12 }}>Srivilliputhur, Virudhunagar - 626 125.</p>
                  <p style={{ margin: '2px 0', fontSize: 12 }}><strong>GSTIN:</strong> 33BDVPR1363J1Z2 | <strong>Mobile:</strong> 94431 12034</p>
                  <h3 style={{ margin: '14px 0 6px 0', fontSize: 15, textDecoration: 'underline', fontWeight: 700 }}>TAX INVOICE</h3>
                  <span style={{ fontSize: 11, fontStyle: 'italic' }}>Original for Recipient</span>
                </div>

                {/* Consignee & Details Grid */}
                <div style={{ display: 'flex', justifyContent: 'space-between', border: '1px solid #b45309', padding: 12, marginBottom: 20, fontSize: 12 }}>
                  <div>
                    <strong>Consignee Details:</strong>
                    <div style={{ marginTop: 4, fontWeight: 700 }}>{invoiceData.consignee}</div>
                    {invoiceData.customerId && (
                      <div style={{ fontSize: 11, color: '#334155' }}>Customer ID: #{invoiceData.customerId}</div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div><strong>Invoice No:</strong> {invoiceData.invoiceNo}</div>
                    <div><strong>Date:</strong> {new Date(invoiceData.date).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })}</div>
                  </div>
                </div>

                {/* Items Table */}
                <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 20, fontSize: 12, border: '1px solid #b45309' }}>
                  <thead>
                    <tr style={{ background: '#fef3c7', borderBottom: '1px solid #b45309' }}>
                      <th style={{ border: '1px solid #b45309', padding: 6, width: 30 }}>S.N</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, textAlign: 'left' }}>Description of Ornaments</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, width: 60 }}>HSN</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right', width: 70 }}>Net Wt (g)</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right', width: 60 }}>Wastage %</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right', width: 65 }}>Stone Wt (g)</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right', width: 70 }}>Gross Wt</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right', width: 70 }}>Rate/g</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right', width: 70 }}>Making (₹)</th>
                      <th style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right', width: 90 }}>Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceData.items.map((item, index) => {
                      const gross = Math.max(0, item.netWeight * (1 + item.wastagePct / 100) - (Number(item.stoneWeight) || 0));
                      return (
                        <tr key={index}>
                          <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'center' }}>{index + 1}</td>
                           <td style={{ border: '1px solid #b45309', padding: 6 }}>{item.description}</td>
                           <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'center' }}>{item.hsnCode}</td>
                           <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>{Number(item.netWeight).toFixed(3)}g</td>
                           <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>{item.wastagePct}%</td>
                           <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>{Number(item.stoneWeight || 0).toFixed(3)}g</td>
                           <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>{gross.toFixed(3)}g</td>
                           <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>₹{Number(item.rate).toLocaleString('en-IN')}</td>
                           <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>₹{Number(item.makingCharges).toLocaleString('en-IN')}</td>
                           <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>₹{Number(item.amount).toLocaleString('en-IN')}</td>
                        </tr>
                      );
                    })}
                    {Number(invoiceData.otherCharges) > 0 && (
                      <tr>
                        <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'center' }}>{invoiceData.items.length + 1}</td>
                        <td style={{ border: '1px solid #b45309', padding: 6 }} colSpan="8">Other Charges / Additions</td>
                        <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>₹{Number(invoiceData.otherCharges).toLocaleString('en-IN')}</td>
                      </tr>
                    )}
                    <tr style={{ fontWeight: 'bold' }}>
                      <td colSpan="3" style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>Total Weight &amp; Subtotal:</td>
                      <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>
                        {invoiceData.items.reduce((sum, i) => sum + (Number(i.netWeight) || 0), 0).toFixed(3)}g
                      </td>
                      <td style={{ border: '1px solid #b45309' }}></td>
                      <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>
                        {invoiceData.items.reduce((sum, i) => sum + (Number(i.stoneWeight) || 0), 0).toFixed(3)}g
                      </td>
                      <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>
                        {invoiceData.items.reduce((sum, i) => sum + Math.max(0, Number(i.netWeight) * (1 + (Number(i.wastagePct) || 0) / 100) - (Number(i.stoneWeight) || 0)), 0).toFixed(3)}g
                      </td>
                      <td colSpan="2" style={{ border: '1px solid #b45309' }}></td>
                      <td style={{ border: '1px solid #b45309', padding: 6, textAlign: 'right' }}>₹{subTotal.toLocaleString('en-IN')}</td>
                    </tr>
                  </tbody>
                </table>

                {/* Taxes & Deductions Calculations Block */}
                <div style={{ display: 'flex', gap: 14, marginBottom: 20, fontSize: 12 }}>
                  {/* Words */}
                  <div style={{ flex: 1, border: '1px solid #b45309', padding: 10 }}>
                    <strong>Amount Chargeable in Words:</strong>
                    <div style={{ marginTop: 6, fontStyle: 'italic', fontWeight: 600 }}>{convertToWords(finalAmount)}</div>
                  </div>
                  
                  {/* Tax summary table */}
                  <div style={{ width: 320 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #b45309', fontSize: 11 }}>
                      <tbody>
                        <tr>
                          <td style={{ border: '1px solid #b45309', padding: 4 }}>Subtotal Taxable</td>
                          <td style={{ border: '1px solid #b45309', padding: 4, textAlign: 'right' }}>₹{subTotal.toFixed(2)}</td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid #b45309', padding: 4 }}>CGST ({invoiceData.cgstRate}%)</td>
                          <td style={{ border: '1px solid #b45309', padding: 4, textAlign: 'right' }}>₹{cgstAmount.toFixed(2)}</td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid #b45309', padding: 4 }}>SGST ({invoiceData.sgstRate}%)</td>
                          <td style={{ border: '1px solid #b45309', padding: 4, textAlign: 'right' }}>₹{sgstAmount.toFixed(2)}</td>
                        </tr>
                        <tr style={{ fontWeight: 'bold', background: '#fef3c7' }}>
                          <td style={{ border: '1px solid #b45309', padding: 4 }}>Grand Total</td>
                          <td style={{ border: '1px solid #b45309', padding: 4, textAlign: 'right' }}>₹{grandTotal.toFixed(2)}</td>
                        </tr>
                        {invoiceData.oldGoldAmount > 0 && (
                          <>
                            <tr>
                              <td style={{ border: '1px solid #b45309', padding: 4, color: '#c00' }}>Old Gold Exchange (Deduction)</td>
                              <td style={{ border: '1px solid #b45309', padding: 4, textAlign: 'right', color: '#c00' }}>
                                - ₹{Number(invoiceData.oldGoldAmount).toFixed(2)}
                              </td>
                            </tr>
                            <tr style={{ fontWeight: 'bold', background: '#fef3c7', fontSize: 12 }}>
                              <td style={{ border: '1px solid #b45309', padding: 4 }}>Final Payable Amount</td>
                              <td style={{ border: '1px solid #b45309', padding: 4, textAlign: 'right' }}>₹{finalAmount.toLocaleString('en-IN')}</td>
                            </tr>
                          </>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Declarations & Signature */}
                <div className="signatory-section" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 36, fontSize: 12 }}>
                  <div style={{ width: '60%' }}>
                    <p style={{ margin: 0 }}><strong>Declaration:</strong></p>
                    <p style={{ margin: '4px 0 0 0', fontSize: 10, lineHeight: 1.4 }}>
                      We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.
                    </p>
                  </div>
                  <div style={{ textAlign: 'right', width: '30%' }}>
                    <p style={{ margin: 0 }}>For <strong>M S GOLD SMITH</strong></p>
                    <p style={{ marginTop: 40, borderTop: '1px solid #b45309', display: 'inline-block', width: 140, paddingTop: 4 }}>Authorised Signatory</p>
                  </div>
                </div>
              </div>


            </div>
          </div>
        </div>
      )}

      {/* PHOTOS MANAGER MODAL */}
      {showPhotoManager && photoManagerInvoice && (
        <div className="modal-overlay" style={{ zIndex: 12000 }}>
          <div className="modal-box" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <div className="modal-title">✦ Reference Photos — Invoice #{photoManagerInvoice.invoiceNo}</div>
              <button className="modal-close" onClick={() => { setShowPhotoManager(false); setPhotoManagerInvoice(null); }}>✕</button>
            </div>
            
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', background: 'var(--bg-elevated)', padding: '12px 16px', borderRadius: 8, border: '1px solid var(--border-subtle)', fontSize: 13 }}>
                <div><strong>Customer:</strong> {photoManagerInvoice.customerName}</div>
                <div><strong>Date:</strong> {photoManagerInvoice.date}</div>
              </div>

              {photoManagerMessage && (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: 8,
                  fontSize: 13,
                  fontWeight: 500,
                  textAlign: 'center',
                  background: photoManagerMessage.type === 'success' ? 'rgba(74, 222, 128, 0.1)' : 'rgba(248, 113, 113, 0.1)',
                  color: photoManagerMessage.type === 'success' ? '#4ade80' : '#f87171',
                  border: photoManagerMessage.type === 'success' ? '1px solid rgba(74, 222, 128, 0.2)' : '1px solid rgba(248, 113, 113, 0.2)',
                }}>
                  {photoManagerMessage.text}
                </div>
              )}

              <div style={{ position: 'relative' }}>
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => handlePhotoUploadForInvoice(photoManagerInvoice.id, e.target.files[0])}
                  style={{
                    position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%'
                  }}
                  id="photo-manager-file-input"
                />
                <div style={{
                  padding: '24px 20px',
                  border: '2px dashed var(--border-strong)',
                  borderRadius: 10,
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: 13,
                  background: 'rgba(251,191,36,0.02)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer'
                }}>
                  <span style={{ fontSize: 28 }}>📷</span>
                  <span style={{ fontWeight: 600, color: 'var(--gold-300)' }}>Click to Upload/Add End Product Photo</span>
                  <span>Supports multiple photos (Max 2MB per file)</span>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 12 }}>
                  Uploaded Photos ({parseInvoicePhotos(photoManagerInvoice.productPhoto).length})
                </div>
                
                {(() => {
                  const photos = parseInvoicePhotos(photoManagerInvoice.productPhoto);
                  if (photos.length === 0) {
                    return (
                      <div className="empty-state" style={{ padding: '30px 20px', border: '1px dashed var(--border-subtle)', borderRadius: 8 }}>
                        <div className="empty-state-icon" style={{ fontSize: 32 }}>📸</div>
                        <div className="empty-state-text">No reference photos uploaded yet.</div>
                      </div>
                    );
                  }
                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 16 }}>
                      {photos.map((p, idx) => (
                        <div
                          key={idx}
                          style={{
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-default)',
                            borderRadius: 10,
                            overflow: 'hidden',
                            position: 'relative',
                            display: 'flex',
                            flexDirection: 'column'
                          }}
                        >
                          <img
                            src={p}
                            alt={`Photo ${idx + 1}`}
                            style={{
                              width: '100%',
                              height: 110,
                              objectFit: 'cover',
                              cursor: 'zoom-in'
                            }}
                            onClick={() => {
                              const newWindow = window.open();
                              newWindow.document.write(`<img src="${p}" style="max-width:100%; max-height:100%; display:block; margin:auto;" />`);
                            }}
                            title="Click to view full size"
                          />
                          <div style={{
                            padding: '8px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            background: 'var(--bg-card)',
                            borderTop: '1px solid var(--border-subtle)',
                            minHeight: 34,
                            alignItems: 'center'
                          }}>
                            {deletingPhotoIndex === idx ? (
                              <div style={{ display: 'flex', width: '100%', gap: 4 }}>
                                <button
                                  type="button"
                                  className="btn-danger"
                                  style={{ padding: '4px 6px', fontSize: 9, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold' }}
                                  onClick={() => {
                                    handlePhotoDeleteForInvoice(photoManagerInvoice.id, idx);
                                    setDeletingPhotoIndex(null);
                                  }}
                                >
                                  Delete?
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '4px 6px', fontSize: 9, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                  onClick={() => setDeletingPhotoIndex(null)}
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '4px 6px', fontSize: 10, flex: 1, marginRight: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                  onClick={() => handleDownloadPhoto(p, idx, photoManagerInvoice.invoiceNo)}
                                  title="Download to device"
                                >
                                  ⬇️ Save
                                </button>
                                <button
                                  type="button"
                                  className="btn-danger"
                                  style={{ padding: '4px 6px', fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                  onClick={() => setDeletingPhotoIndex(idx)}
                                  title="Delete photo"
                                >
                                  🗑️
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => { setShowPhotoManager(false); setPhotoManagerInvoice(null); }}
              >
                Close Manager
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function TotalRow({ label, value, highlight }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      padding: '4px 0',
    }}>
      <span style={{ fontSize: 12, color: highlight ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: highlight ? 700 : 500 }}>{label}</span>
      <span style={{ fontSize: highlight ? 14 : 12, fontWeight: 700, color: highlight ? 'var(--gold-300)' : 'var(--text-secondary)' }}>{value}</span>
    </div>
  );
}

export default Invoice;