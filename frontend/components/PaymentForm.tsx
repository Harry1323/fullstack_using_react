import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { v4 as uuidv4 } from "uuid";
import {
  InvoiceType,
  PaymentDetail,
  InvoiceDetail,
  FormSubmission,
  ExtractedData,
  Entity,
  Division,
  BankAccount,
} from "../types";

interface PaymentFormProps {
  // Props are now largely handled by Router state/Location
}

interface ProfitCenter {
  code: string;
  name: string;
  entityCode: string;
}

interface CreditControlArea {
  code: string;
  description: string;
}

const formatCurrency = (amount: number): string => {
  return amount.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

const PaymentForm: React.FC<PaymentFormProps> = () => {
  const navigate = useNavigate();
  const location = useLocation();
  // Retrieve initial data passed from UploadAdvise via router state
  const initialData = location.state?.initialData as ExtractedData | undefined;

  // Master Data State
  const [masterEntities, setMasterEntities] = useState<Entity[]>([]);
  const [masterDivisions, setMasterDivisions] = useState<Division[]>([]);
  const [masterBankAccounts, setMasterBankAccounts] = useState<BankAccount[]>(
    []
  );
  const [masterCreditControlAreas, setMasterCreditControlAreas] = useState<
    CreditControlArea[]
  >([]);
  const [masterProfitCenters, setMasterProfitCenters] = useState<
    ProfitCenter[]
  >([]);
  const [isLoadingMasterData, setIsLoadingMasterData] = useState(true);

  const [invoiceType, setInvoiceType] = useState<InvoiceType>(
    InvoiceType.SPECIFIC
  );
  const [customerCode, setCustomerCode] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [entityCode, setEntityCode] = useState("");
  const [divisionCode, setDivisionCode] = useState("");
  const [caseType, setCaseType] = useState<
    "Domestic" | "Import" | "Export" | ""
  >("");
  const [bankAccount, setBankAccount] = useState("");
  const [creditControlArea, setCreditControlArea] = useState("");
  const [profitCenter, setProfitCenter] = useState("");
  const [remark, setRemark] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isSingleRecordMode, setIsSingleRecordMode] = useState(false);
  const [currentStep, setCurrentStep] = useState(1);
  const [isCustomerLooking, setIsCustomerLooking] = useState(false);
  const [validationPopup, setValidationPopup] = useState<string[]>([]);
  const [popupIndex, setPopupIndex] = useState(0);

  // High Priority mode does not restrict record count anymore, it relies on the backend to shift the queue.




  const [paymentDetails, setPaymentDetails] = useState<PaymentDetail[]>([
    {
      id: uuidv4(),
      bankReferenceNumber: "",
      amount: null,
      paymentDate: new Date().toISOString().split("T")[0],
    },
  ]);
  const [invoiceDetails, setInvoiceDetails] = useState<InvoiceDetail[]>([
    {
      id: uuidv4(),
      invoiceNumber: "",
      invoiceAmount: null,
      invoiceAmountPaid: null,
      tdsAmount: null,
      gstWithheldAmount: null,
      invoiceAmountDeducted: null,
    },
  ]);

  const [customerValidDivisions, setCustomerValidDivisions] = useState<string[]>([]);
  const [customerValidEntities, setCustomerValidEntities] = useState<string[]>([]);
  const [customerCodeError, setCustomerCodeError] = useState("");

  const dataFetchedRef = useRef(false);

  // Fetch Master Data
  useEffect(() => {
    if (dataFetchedRef.current) return;
    dataFetchedRef.current = true;

    const fetchMasterData = async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch("/api/master-data", {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (res.ok) {
          const data = await res.json();
          setMasterEntities(data.entities);
          setMasterDivisions(data.divisions);
          setMasterBankAccounts(data.bankAccounts);
          setMasterCreditControlAreas(data.creditControlAreas);
          setMasterProfitCenters(data.profitCenters);
        }
      } catch (error) {
        console.error("Failed to load master data", error);
        setFormError("Failed to load form options. Please reload the page.");
      } finally {
        setIsLoadingMasterData(false);
      }
    };

    fetchMasterData();
  }, []);

  useEffect(() => {
    if (initialData) {
      setInvoiceType(initialData.invoiceType || InvoiceType.SPECIFIC);
      setCustomerCode(initialData.customerCode || "");
      setCustomerName(initialData.customerName || "");
      setEntityCode(initialData.entityCode || "");
      setDivisionCode(initialData.divisionCode || "");
      setCaseType(initialData.caseType || "");
      setBankAccount(initialData.bankAccount || "");
      setCreditControlArea(initialData.creditControlArea || "");
      setProfitCenter(initialData.profitCenter || "");
      setRemark(initialData.remark || "");

      // Auto-select entity based on bank account
      if (initialData.bankAccount && masterBankAccounts.length > 0) {
        const matchedAccount = masterBankAccounts.find(
          (acc) =>
            acc.name.toLowerCase() === initialData.bankAccount!.toLowerCase() ||
            acc.glCode === initialData.bankAccount
        );
        if (matchedAccount) {
          setEntityCode(matchedAccount.entityCode);
          setBankAccount(matchedAccount.glCode);
        }
      }

      if (initialData.paymentDetails && initialData.paymentDetails.length > 0) {
        setPaymentDetails(initialData.paymentDetails);
      }
      if (initialData.invoiceDetails && initialData.invoiceDetails.length > 0) {
        setInvoiceDetails(initialData.invoiceDetails);
      }
    }
  }, [initialData, masterBankAccounts]);

  // Auto-classify Case Type based on Customer Code prefix
  useEffect(() => {
    if (customerCode.length >= 2) {
      const prefix = customerCode.slice(0, 2);
      if (prefix === "20" || prefix === "21") {
        setCaseType("Export");
      } else if (prefix === "10") {
        setCaseType("Domestic");
      } else if (prefix === "90") {
        setCaseType("One-time" as any);
      }
      // For any other prefix (e.g. Import), leave caseType unchanged so user can pick manually
    }
  }, [customerCode]);

  // Customer Lookup
  useEffect(() => {
    const fetchCustomer = async () => {
      if (customerCode.trim().length > 0) {
        setIsCustomerLooking(true);
        try {
          const token = localStorage.getItem("token");
          const res = await fetch(`/api/customers/${customerCode}`, {
            headers: { Authorization: `Bearer ${token}` },
          });

          if (res.ok) {
            const data = await res.json();
            setCustomerName(data.name);
            setCustomerValidDivisions(data.divisions || []);
            setCustomerValidEntities(data.entities || []);
            setCustomerCodeError("");
          } else {
            setCustomerName("");
            setCustomerValidDivisions([]);
            setCustomerValidEntities([]);
            setCustomerCodeError("Customer code not found.");
          }
        } catch (e) {
          setCustomerName("");
          setCustomerValidDivisions([]);
          setCustomerValidEntities([]);
          setCustomerCodeError("Error searching customer.");
        } finally {
          setIsCustomerLooking(false);
        }
      } else {
        setCustomerName("");
        setCustomerValidDivisions([]);
        setCustomerValidEntities([]);
        setCustomerCodeError("");
        setIsCustomerLooking(false);
      }
    };

    fetchCustomer();
  }, [customerCode]);

  const invoiceTotals = useMemo(() => {
    const safeSum = (arr: InvoiceDetail[], key: keyof InvoiceDetail) =>
      arr.reduce((acc, item) => acc + (Number(item[key]) || 0), 0);

    return {
      count: invoiceDetails.length,
      totalInvoiceAmount: safeSum(invoiceDetails, "invoiceAmount"),
      totalInvoiceAmountPaid: safeSum(invoiceDetails, "invoiceAmountPaid"),
      totalTdsAmount: safeSum(invoiceDetails, "tdsAmount"),
      totalGstWithheld: safeSum(invoiceDetails, "gstWithheldAmount"),
      totalInvoiceAmountDeducted: safeSum(
        invoiceDetails,
        "invoiceAmountDeducted"
      ),
    };
  }, [invoiceDetails]);

  const handleDetailChange = <T,>(
    id: string,
    field: keyof T,
    value: any,
    setter: React.Dispatch<React.SetStateAction<T[]>>
  ) => {
    setter((prev) =>
      prev.map((item) =>
        (item as any).id === id ? { ...item, [field]: value } : item
      )
    );
    const errorKey = `${id}-${String(field)}`;
    if (fieldErrors[errorKey]) {
      setFieldErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[errorKey];
        return newErrors;
      });
    }
  };

  const addDetail = <T,>(
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    newDetail: T
  ) => {
    setter((prev) => [...prev, newDetail]);
  };

  const removeDetail = <T,>(
    id: string,
    setter: React.Dispatch<React.SetStateAction<T[]>>
  ) => {
    setter((prev) => prev.filter((item) => (item as any).id !== id));
  };

  // Determine if general details (Customer, Division, CCA, Profit Center) are required
  const isGeneralDetailsRequired = invoiceType !== InvoiceType.SPECIFIC;

  const fieldLabel = (key: string): string => {
    const labels: Record<string, string> = {
      entityCode: "Entity Code",
      bankAccount: "Bank Account (GL Code)",
      divisionCode: "Division Code",
      creditControlArea: "Credit Control Area",
      profitCenter: "Profit Center",
      customerCode: "Customer Code",
      caseType: "Case Type",
    };
    if (labels[key]) return labels[key];
    // payment/invoice row fields: "<uuid>-fieldName"
    const parts = key.split("-");
    const field = parts[parts.length - 1];
    const rowNum = (() => {
      const id = parts.slice(0, -1).join("-");
      const pi = paymentDetails.findIndex(p => p.id === id);
      if (pi !== -1) return `Payment #${pi + 1}`;
      const ii = invoiceDetails.findIndex(i => i.id === id);
      if (ii !== -1) return `Invoice #${ii + 1}`;
      return "";
    })();
    const fieldNames: Record<string, string> = {
      bankReferenceNumber: "Bank Ref (UTR/Cheque)",
      amount: "Amount",
      invoiceNumber: "Invoice No./Ref",
      invoiceAmountPaid: "Invoice Amount Paid",
    };
    return rowNum ? `${rowNum} — ${fieldNames[field] || field}` : (fieldNames[field] || field);
  };

  const validateForm = (): boolean => {
    setFormError(null);
    setFieldErrors({});

    let hasError = false;
    const newFieldErrors: Record<string, string> = {};

    // 1. Top Level Validation
    if (!entityCode) {
      newFieldErrors["entityCode"] = "Entity Code is required";
      hasError = true;
    }
    if (!bankAccount) {
      newFieldErrors["bankAccount"] = "Bank Account is required";
      hasError = true;
    }

    // Validation for General Details (Hidden for SPECIFIC)
    if (isGeneralDetailsRequired) {
      if (!divisionCode) {
        newFieldErrors["divisionCode"] = "Division Code is required";
        hasError = true;
      }
      if (!creditControlArea) {
        newFieldErrors["creditControlArea"] = "Credit Control Area is required";
        hasError = true;
      }
      if (!profitCenter) {
        newFieldErrors["profitCenter"] = "Profit Center is required";
        hasError = true;
      }

      // if (customerCode.length !== 8) {
      //   newFieldErrors["customerCode"] =
      //     "Customer code must be 8 digits number.";
      //   hasError = true;
      // } else if (customerCodeError) {
      if (!customerCode.trim()) {
        newFieldErrors["customerCode"] = "Customer code is required";
        hasError = true;
      } else if (customerCodeError) {
        newFieldErrors["customerCode"] = customerCodeError;
        hasError = true;
      }
    }

    // Case Type is always mandatory
    if (!caseType) {
      newFieldErrors["caseType"] = "Case Type is required";
      hasError = true;
    }

    // 2. Payment Details Validation
    paymentDetails.forEach((p) => {
      const ref = p.bankReferenceNumber?.trim() || "";
      if (!ref) {
        newFieldErrors[`${p.id}-bankReferenceNumber`] = "Required";
        hasError = true;
      } else {
        const isNumeric = /^\d+$/.test(ref);

        if (isNumeric) {
          // It could be a Cheque (6-9 digits) or a numeric UTR (12-22 digits)
          const isCheque = /^\d{6,9}$/.test(ref);
          const isUTR = /^\d{12,22}$/.test(ref); // Allow numeric UTRs

          if (!isCheque && !isUTR) {
            newFieldErrors[`${p.id}-bankReferenceNumber`] =
              "Invalid format. Cheque: 6-9 digits. UTR: 12-22 digits.";
            hasError = true;
          }
        } else {
          // Alphanumeric: Must be a UTR (12-22 chars)
          if (!/^[a-zA-Z0-9]{12,22}$/.test(ref)) {
            newFieldErrors[`${p.id}-bankReferenceNumber`] =
              "UTR must be 12-22 alphanumeric characters.";
            hasError = true;
          }
        }
      }

      if (p.amount === null || p.amount === undefined) {
        newFieldErrors[`${p.id}-amount`] = "Required";
        hasError = true;
      }
    });

    if (invoiceType === InvoiceType.SPECIFIC) {
      // 3. Invoice Details Validation
      invoiceDetails.forEach((i) => {
        const num = i.invoiceNumber?.trim() || "";

        if (!num) {
          newFieldErrors[`${i.id}-invoiceNumber`] = "Required";
          hasError = true;
        } else {
          const isAlphanumeric = /^[a-zA-Z0-9]+$/.test(num);
          const isOnlyAlphabets = /^[a-zA-Z]+$/.test(num);
          if (!isAlphanumeric || isOnlyAlphabets) {
            newFieldErrors[`${i.id}-invoiceNumber`] =
              "Must be alphanumeric (not only alphabets).";
            hasError = true;
          }
        }

        // Invoice Amount Paid is mandatory for SPECIFIC
        if (i.invoiceAmountPaid === null || i.invoiceAmountPaid === undefined) {
          newFieldErrors[`${i.id}-invoiceAmountPaid`] = "Required";
          hasError = true;
        }
      });

      // 4. Cross-Field Validation
      const bankRefs = new Set(
        paymentDetails
          .map((p) => p.bankReferenceNumber?.trim().toLowerCase())
          .filter(Boolean)
      );

      invoiceDetails.forEach((i) => {
        const num = i.invoiceNumber?.trim().toLowerCase();
        if (num && bankRefs.has(num)) {
          newFieldErrors[`${i.id}-invoiceNumber`] = "Cannot match Bank Ref";
          paymentDetails.forEach((p) => {
            if (p.bankReferenceNumber?.trim().toLowerCase() === num) {
              newFieldErrors[`${p.id}-bankReferenceNumber`] =
                "Cannot match Invoice No./Ref";
            }
          });
          hasError = true;
        }
      });

      // 5. Total Amount Check
      const totalPaymentAmount = paymentDetails.reduce(
        (sum, p) => sum + (Number(p.amount) || 0),
        0
      );

      if (
        Math.abs(totalPaymentAmount - invoiceTotals.totalInvoiceAmountPaid) >
        0.01
      ) {
        setFormError(
          `Validation Error: Total Payment Amount (${formatCurrency(
            totalPaymentAmount
          )}) must match Total Invoice Amount Paid (${formatCurrency(
            invoiceTotals.totalInvoiceAmountPaid
          )}).`
        );
        hasError = true;
      }
    }

    setFieldErrors(newFieldErrors);

    if (hasError || (formError && formError.length > 0)) {
      if (!formError) {
        setFormError("Please fix the highlighted errors.");
      }
      // Build popup list from field errors + amount mismatch
      const popupMessages = Object.keys(newFieldErrors).map(fieldLabel);
      if (formError || (Math.abs(
        paymentDetails.reduce((s, p) => s + (Number(p.amount) || 0), 0) -
        invoiceTotals.totalInvoiceAmountPaid
      ) > 0.01 && invoiceType === InvoiceType.SPECIFIC)) {
        // amount mismatch already set in formError, don't duplicate in popup
      }
      if (popupMessages.length > 0) {
        setValidationPopup(popupMessages);
        setPopupIndex(0);
      }
      return false;
    }
    return true;
  };

  // Step logic: step 1 = Payment Info, step 2 = Payment Details, step 3 = Invoice Details (if SPECIFIC), step 4 = Preview
  const totalSteps = invoiceType === InvoiceType.SPECIFIC ? 3 : 2;
  const stepLabels = invoiceType === InvoiceType.SPECIFIC
    ? ["Payment Info", "Payment Details", "Invoice Details"]
    : ["Payment Info", "Payment Details"];

  const handlePreview = () => {
    if (validateForm()) {
      setIsPreviewOpen(true);
      window.scrollTo(0, 0);
    }
  };

  const handleFinalSubmit = async () => {
    setIsSubmitting(true);
    try {
      const payload = {
        invoiceType,
        isSingleRecordMode,
        // Only send general details if required (Advance or Outstanding)
        customerCode: isGeneralDetailsRequired ? customerCode : undefined,
        customerName: isGeneralDetailsRequired ? customerName : undefined,
        divisionCode: isGeneralDetailsRequired ? divisionCode : undefined,
        creditControlArea: isGeneralDetailsRequired
          ? creditControlArea
          : undefined,
        profitCenter: isGeneralDetailsRequired ? profitCenter : undefined,

        entityCode,
        caseType,
        bankAccount,
        remark: remark || undefined,
        paymentDetails,
        invoiceDetails:
          invoiceType === InvoiceType.SPECIFIC ? invoiceDetails : undefined,
      };

      const token = localStorage.getItem("token");
      const response = await fetch("/api/forms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Submission failed");
      }

      // On success, navigate back to dashboard
      navigate("/", { state: { submitted: true } });
    } catch (error: any) {
      setFormError(error.message || "Failed to submit form. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClear = () => {
    // Reset all state to initial values
    setInvoiceType(InvoiceType.SPECIFIC);
    setCustomerCode("");
    setCustomerName("");
    setEntityCode("");
    setDivisionCode("");
    setCaseType("");
    setBankAccount("");
    setCreditControlArea("");
    setProfitCenter("");
    setRemark("");
    setFormError(null);
    setFieldErrors({});
    setCustomerCodeError("");

    setPaymentDetails([
      {
        id: uuidv4(),
        bankReferenceNumber: "",
        amount: null,
        paymentDate: new Date().toISOString().split("T")[0],
      },
    ]);
    setInvoiceDetails([
      {
        id: uuidv4(),
        invoiceNumber: "",
        invoiceAmount: null,
        invoiceAmountPaid: null,
        tdsAmount: null,
        gstWithheldAmount: null,
        invoiceAmountDeducted: null,
      },
    ]);
    window.scrollTo(0, 0);
  };

  const filteredEntities = useMemo(() => {
    // Always restrict the Entity dropdown to only codes 1000 and 2000
    const allowedCodes = ["1000", "2000"];
    let entities = masterEntities.filter(e => allowedCodes.includes(e.code));

    // When a customer code is entered and its valid entities are known,
    // further narrow to the intersection (e.g. customer only belongs to 1000)
    if (customerCode.trim() !== "" && customerValidEntities.length > 0) {
      entities = entities.filter(e => customerValidEntities.includes(e.code));
    }

    return entities;
  }, [masterEntities, customerCode, customerValidEntities]);

  // Auto-select entity if there's only one valid option
  useEffect(() => {
    if (filteredEntities.length === 1 && entityCode !== filteredEntities[0].code) {
      setEntityCode(filteredEntities[0].code);
      setDivisionCode(""); // Reset dependent fields
      setBankAccount("");
      setProfitCenter("");
      setCreditControlArea("");
      // Clear any entity errors
      if (fieldErrors["entityCode"]) {
        setFieldErrors(prev => {
          const newErrors = { ...prev };
          delete newErrors["entityCode"];
          return newErrors;
        });
      }
    } else if (filteredEntities.length === 0 && entityCode !== "") {
      // If customer changes and doesn't belong to current entity
      setEntityCode("");
      setDivisionCode("");
      setBankAccount("");
      setProfitCenter("");
      setCreditControlArea("");
    }
  }, [filteredEntities, entityCode, fieldErrors]);

  const filteredDivisions = useMemo(() => {
    if (!entityCode) return [];
    let entityDivisions = masterDivisions.filter((d) => d.entityCode === entityCode);

    // If a customer is entered and valid divisions are loaded, filter entity divisions
    if (customerCode.trim() !== "" && customerValidDivisions.length > 0) {
      entityDivisions = entityDivisions.filter(d => customerValidDivisions.includes(d.code));
    }
    return entityDivisions;
  }, [entityCode, masterDivisions, customerCode, customerValidDivisions]);

  // Auto-select division if there's only one valid option
  useEffect(() => {
    if (filteredDivisions.length === 1 && divisionCode !== filteredDivisions[0].code) {
      setDivisionCode(filteredDivisions[0].code);
      setCreditControlArea(""); // Reset dependent fields
      // Clear any division errors
      if (fieldErrors["divisionCode"]) {
        setFieldErrors(prev => {
          const newErrors = { ...prev };
          delete newErrors["divisionCode"];
          return newErrors;
        });
      }
    } else if (filteredDivisions.length === 0 && divisionCode !== "") {
      // If entity changes and no divisions match, or customer changes and doesn't belong to current division
      setDivisionCode("");
      setCreditControlArea("");
    }
  }, [filteredDivisions, divisionCode, fieldErrors]);

  const filteredBankAccounts = entityCode
    ? masterBankAccounts.filter((b) => b.entityCode === entityCode)
    : [];
  const filteredProfitCenters = entityCode
    ? masterProfitCenters.filter((p) => p.entityCode === entityCode)
    : [];

  // Filter CCA based on Division Code (Last 2 digits rule)
  const filteredCreditControlAreas = useMemo(() => {
    if (!divisionCode) return [];
    // Extract last 2 digits of the Division Code (e.g., '16' from '16', '10' from '1010')
    // Assuming divisionCode itself is just '16', '20', etc.
    const divSuffix = divisionCode.slice(-2);

    return masterCreditControlAreas.filter((cca) =>
      cca.code.endsWith(divSuffix)
    );
  }, [divisionCode, masterCreditControlAreas]);

  const getInputClass = (errorKey?: string) => {
    const hasError = errorKey && fieldErrors[errorKey];
    return `mt-1 block w-full rounded-md shadow-sm sm:text-sm ${hasError
      ? "border-red-300 text-red-900 focus:border-red-500 focus:ring-red-500 placeholder-red-300"
      : "border-gray-300 focus:border-blue-500 focus:ring-blue-500"
      }`;
  };

  if (isLoadingMasterData) {
    return (
      <div className="flex justify-center items-center h-64">
        <svg
          className="animate-spin h-8 w-8 text-blue-600"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          ></circle>
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
          ></path>
        </svg>
        <span className="ml-2 text-gray-600">Loading form options...</span>
      </div>
    );
  }

  return (
    <div className="bg-white p-8 rounded-xl shadow-lg">
      <style>{`
        .switch {
          position: relative;
          display: inline-block;
          width: 50px;
          height: 24px;
        }
        .switch input { opacity: 0; width: 0; height: 0; }
        .slider {
          position: absolute; cursor: pointer;
          top: 0; left: 0; right: 0; bottom: 0;
          background-color: #ccc; transition: .4s; border-radius: 24px;
        }
        .slider:before {
          position: absolute; content: "";
          height: 18px; width: 18px; left: 3px; bottom: 3px;
          background-color: white; transition: .4s; border-radius: 50%;
        }
        input:checked + .slider { background-color: #2563eb; }
        input:checked + .slider:before { transform: translateX(26px); }
        .tooltip-container { position: relative; display: inline-flex; }
        .tooltip-box {
          visibility: hidden; opacity: 0; transition: opacity 0.2s;
          position: absolute; bottom: 125%; right: 0;
          background: #1e3a5f; color: white; font-size: 12px;
          padding: 8px 12px; border-radius: 6px; width: 260px;
          z-index: 10; line-height: 1.5;
        }
        .tooltip-container:hover .tooltip-box { visibility: visible; opacity: 1; }
      `}</style>

      {/* Step Indicator */}
      <div className="mb-8">
        <div className="flex items-center justify-between">
          {stepLabels.map((label, idx) => {
            const step = idx + 1;
            const isCompleted = currentStep > step;
            const isActive = currentStep === step;
            return (
              <React.Fragment key={step}>
                <div className="flex flex-col items-center">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold border-2 transition-colors ${
                    isCompleted ? "bg-blue-600 border-blue-600 text-white"
                    : isActive ? "bg-white border-blue-600 text-blue-600"
                    : "bg-white border-gray-300 text-gray-400"
                  }`}>
                    {isCompleted ? (
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    ) : step}
                  </div>
                  <span className={`mt-1 text-xs font-medium ${
                    isActive ? "text-blue-600" : isCompleted ? "text-blue-500" : "text-gray-400"
                  }`}>{label}</span>
                </div>
                {idx < totalSteps - 1 && (
                  <div className={`flex-1 h-0.5 mx-2 mb-4 transition-colors ${
                    currentStep > step ? "bg-blue-600" : "bg-gray-200"
                  }`} />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* High Priority Toggle */}
      {/* <div className="mb-6 flex items-center justify-end bg-blue-50 p-4 rounded-lg border border-blue-100">
        <span className="mr-3 text-sm font-semibold text-blue-900">High Priority Mode</span>
        <div className="tooltip-container mr-3">
          <svg className="h-4 w-4 text-blue-500 cursor-help" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div className="tooltip-box">
            Pushes this submission to the top of the processing queue. Use when payment needs immediate SAP posting.
          </div>
        </div>
        <label className="switch">
          <input
            type="checkbox"
            checked={isSingleRecordMode}
            onChange={(e) => setIsSingleRecordMode(e.target.checked)}
          />
          <span className="slider"></span>
        </label>
      </div> */}

      <form onSubmit={(e) => e.preventDefault()} className="space-y-8">
        {/* Header Section */}
        <div className="border-b border-gray-900/10 pb-8" onFocus={() => setCurrentStep(1)}>
          <h2 className="text-2xl font-semibold leading-7 text-gray-900">
            Payment Information
          </h2>
          <p className="mt-1 text-sm leading-6 text-gray-600">
            Provide details about the payment received.
          </p>
          <div className="mt-6 grid grid-cols-1 gap-x-6 gap-y-6 sm:grid-cols-6">
            <div className="sm:col-span-3 lg:col-span-2">
              <label className="block text-sm font-medium leading-6 text-gray-900">
                Invoice Type *
              </label>
              <select
                value={invoiceType}
                onChange={(e) => setInvoiceType(e.target.value as InvoiceType)}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm"
              >
                {Object.values(InvoiceType).map((it) => (
                  <option key={it} value={it}>
                    {it}
                  </option>
                ))}
              </select>
            </div>

            {isGeneralDetailsRequired && (
              <>
                {/* (current code as per requirement , without adding zero in front )
                 {<div className="sm:col-span-3 lg:col-span-2">
                  <label className="block text-sm font-medium leading-6 text-gray-900">
                    Customer Code *
                  </label>
                  <input
                    type="text"
                    value={customerCode}
                    onChange={(e) => {
                      setCustomerCode(
                        e.target.value.replace(/[^0-9]/g, "").slice(0, 8)
                      );
                      if (fieldErrors["customerCode"]) {
                        const newErrors = { ...fieldErrors };
                        delete newErrors["customerCode"];
                        setFieldErrors(newErrors);
                      }
                    }}
                    className={getInputClass("customerCode")}
                    placeholder="Enter 8 digits"
                  />
                  {fieldErrors["customerCode"] && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors["customerCode"]}
                    </p>
                  )}
                </div>} */}

                <div className="sm:col-span-3 lg:col-span-2">
                  {/* with adding zero in prefix  */}
                  <label className="block text-sm font-medium leading-6 text-gray-900">
                    Customer Code *
                  </label>
                  <input
                    type="text"
                    value={customerCode}
                    onChange={(e) => {
                      // setCustomerCode(
                      //   e.target.value.replace(/[^0-9]/g, "").slice(0, 8)
                      // );
                      setCustomerCode(e.target.value.replace(/[^0-9]/g, ""));
                      if (fieldErrors["customerCode"]) {
                        const newErrors = { ...fieldErrors };
                        delete newErrors["customerCode"];
                        setFieldErrors(newErrors);
                      }
                    }}
                    // onBlur={(e) => {
                    //   {/* with adding zero in prefix  */}
                    //   const value = e.target.value;
                    //   // {if (value.length >= 6 && value.length < 8) {
                    //   //   setCustomerCode(value.padStart(8, "0"));
                    //   // }}
                    //   if (value.length > 0 && value.length < 8) 
                    //       setCustomerCode(value.padStart(8, "0"));
                    // }}
                    className={getInputClass("customerCode")}
                    placeholder="Enter customer code"
                  />
                  {fieldErrors["customerCode"] && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors["customerCode"]}
                    </p>
                  )}
                </div>
                <div className="sm:col-span-6 lg:col-span-2">
                  <label className="block text-sm font-medium leading-6 text-gray-900">
                    Customer Name
                  </label>
                  <div className="relative mt-1">
                    <input
                      type="text"
                      value={isCustomerLooking ? "" : customerName}
                      readOnly
                      placeholder={isCustomerLooking ? "Looking up..." : ""}
                      className="block w-full rounded-md border-gray-300 bg-gray-100 shadow-sm sm:text-sm"
                    />
                    {isCustomerLooking && (
                      <div className="absolute inset-y-0 right-2 flex items-center">
                        <svg className="animate-spin h-4 w-4 text-blue-500" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                      </div>
                    )}
                  </div>
                  {customerCodeError && (
                    <p className="mt-1 text-xs text-red-600">{customerCodeError}</p>
                  )}
                </div>
              </>
            )}

            <div className="sm:col-span-3 lg:col-span-2">
              <label className="block text-sm font-medium leading-6 text-gray-900">
                Entity Code *
              </label>
              <select
                value={entityCode}
                onChange={(e) => {
                  setEntityCode(e.target.value);
                  setDivisionCode(""); // Reset dependent fields
                  setBankAccount("");
                  setProfitCenter("");
                  setCreditControlArea("");
                  if (fieldErrors["entityCode"]) {
                    const newErrors = { ...fieldErrors };
                    delete newErrors["entityCode"];
                    setFieldErrors(newErrors);
                  }
                }}
                className={getInputClass("entityCode")}
              >
                <option value="">Select Entity</option>
                {filteredEntities.map((e) => (
                  <option key={e.code} value={e.code}>
                    {e.code} - {e.name}
                  </option>
                ))}
              </select>
              {fieldErrors["entityCode"] && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors["entityCode"]}
                </p>
              )}
            </div>

            {isGeneralDetailsRequired && (
              <div className="sm:col-span-3 lg:col-span-2">
                <label className="block text-sm font-medium leading-6 text-gray-900">
                  Division Code *
                </label>
                <select
                  value={divisionCode}
                  onChange={(e) => {
                    setDivisionCode(e.target.value);
                    setCreditControlArea(""); // Reset CCA when division changes
                    if (fieldErrors["divisionCode"]) {
                      const newErrors = { ...fieldErrors };
                      delete newErrors["divisionCode"];
                      setFieldErrors(newErrors);
                    }
                  }}
                  disabled={!entityCode}
                  title={!entityCode ? "Select Entity first" : undefined}
                  className={getInputClass("divisionCode")}
                >
                  <option value="">Select Division</option>
                  {filteredDivisions.map((d, idx) => (
                    <option key={`${d.code}-${idx}`} value={d.code}>
                      {d.code} - {d.name}
                    </option>
                  ))}
                </select>
                {fieldErrors["divisionCode"] && (
                  <p className="mt-1 text-xs text-red-600">
                    {fieldErrors["divisionCode"]}
                  </p>
                )}
              </div>
            )}

            <div className="sm:col-span-3 lg:col-span-2">
              <label className="block text-sm font-medium leading-6 text-gray-900">
                Case Type *
              </label>
              <select
                value={caseType}
                onChange={(e) => {
                  setCaseType(e.target.value as any);
                  if (fieldErrors["caseType"]) {
                    const newErrors = { ...fieldErrors };
                    delete newErrors["caseType"];
                    setFieldErrors(newErrors);
                  }
                }}
                className={getInputClass("caseType")}
              >
                <option value="">Select Type</option>
                <option value="Domestic">Domestic</option>
                <option value="Import">Import</option>
                <option value="Export">Export</option>
              </select>
              {fieldErrors["caseType"] && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors["caseType"]}
                </p>
              )}
            </div>
            <div className="sm:col-span-3 lg:col-span-2">
              <label className="block text-sm font-medium leading-6 text-gray-900">
                Bank Account (GL Code) *
              </label>
              <select
                value={bankAccount}
                onChange={(e) => {
                  setBankAccount(e.target.value);
                  if (fieldErrors["bankAccount"]) {
                    const newErrors = { ...fieldErrors };
                    delete newErrors["bankAccount"];
                    setFieldErrors(newErrors);
                  }
                }}
                disabled={!entityCode}
                title={!entityCode ? "Select Entity first" : undefined}
                className={getInputClass("bankAccount")}
              >
                <option value="">Select Bank</option>
                {filteredBankAccounts.map((b) => (
                  <option key={b.glCode} value={b.glCode}>
                    {b.name}
                  </option>
                ))}
              </select>
              {fieldErrors["bankAccount"] && (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors["bankAccount"]}
                </p>
              )}
            </div>

            {isGeneralDetailsRequired && (
              <>
                <div className="sm:col-span-3 lg:col-span-2">
                  <label className="block text-sm font-medium leading-6 text-gray-900">
                    Credit Control Area *
                  </label>
                  <select
                    value={creditControlArea}
                    onChange={(e) => {
                      setCreditControlArea(e.target.value);
                      if (fieldErrors["creditControlArea"]) {
                        const newErrors = { ...fieldErrors };
                        delete newErrors["creditControlArea"];
                        setFieldErrors(newErrors);
                      }
                    }}
                    disabled={!divisionCode || filteredCreditControlAreas.length === 0}
                    title={!divisionCode ? "Select Division first" : undefined}
                    className={getInputClass("creditControlArea")}
                  >
                    <option value="">Select Area</option>
                    {filteredCreditControlAreas.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} - {a.description}
                      </option>
                    ))}
                  </select>
                  {fieldErrors["creditControlArea"] && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors["creditControlArea"]}
                    </p>
                  )}
                  {divisionCode && filteredCreditControlAreas.length === 0 && (
                    <p className="text-xs text-gray-500 mt-1">
                      No matching area found for this division
                    </p>
                  )}
                </div>
                <div className="sm:col-span-3 lg:col-span-2">
                  <label className="block text-sm font-medium leading-6 text-gray-900">
                    Profit Center *
                  </label>
                  <select
                    value={profitCenter}
                    onChange={(e) => {
                      setProfitCenter(e.target.value);
                      if (fieldErrors["profitCenter"]) {
                        const newErrors = { ...fieldErrors };
                        delete newErrors["profitCenter"];
                        setFieldErrors(newErrors);
                      }
                    }}
                    disabled={!entityCode}
                    title={!entityCode ? "Select Entity first" : undefined}
                    className={getInputClass("profitCenter")}
                  >
                    <option value="">Select Center</option>
                    {filteredProfitCenters.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.code} - {p.name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors["profitCenter"] && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors["profitCenter"]}
                    </p>
                  )}
                </div>
              </>
            )}

            <div className="sm:col-span-full">
              <label className="block text-sm font-medium leading-6 text-gray-900">
                Remark
              </label>
              <textarea
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                rows={2}
                className="mt-1 block w-full rounded-md border-gray-300 shadow-sm sm:text-sm"
              />
            </div>
          </div>
        </div>

        {/* Payment Details Section */}
        <div className="border-b border-gray-900/10 pb-8" onFocus={() => setCurrentStep(2)}>
          <h3 className="text-xl font-semibold text-gray-900">Payment Details</h3>
          <div className="mt-4 space-y-4">
            {paymentDetails.map((detail, index) => (
              <div
                key={detail.id}
                className="grid grid-cols-1 sm:grid-cols-12 gap-x-4 gap-y-2 items-start py-4 border-b last:border-b-0"
              >
                <div className="sm:col-span-5">
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-xs font-medium text-gray-700">
                      Bank Ref (UTR/Cheque) *
                    </label>
                    <span className={`text-xs ${
                      detail.bankReferenceNumber.length > 0 ? "text-gray-500" : "text-gray-300"
                    }`}>{detail.bankReferenceNumber.length}/22</span>
                  </div>
                  <input
                    type="text"
                    maxLength={22}
                    placeholder="Enter Bank Reference Number (UTR/Cheque)"
                    value={detail.bankReferenceNumber}
                    onChange={(e) => {
                      const value = e.target.value.replace(/[^0-9a-zA-Z]/g, "");
                      handleDetailChange(detail.id, "bankReferenceNumber", value, setPaymentDetails);
                    }}
                    className={getInputClass(`${detail.id}-bankReferenceNumber`)}
                  />
                  {fieldErrors[`${detail.id}-bankReferenceNumber`] && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors[`${detail.id}-bankReferenceNumber`]}
                    </p>
                  )}
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Amount *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={detail.amount ?? ""}
                    onChange={(e) =>
                      handleDetailChange(
                        detail.id,
                        "amount",
                        e.target.value ? parseFloat(e.target.value) : null,
                        setPaymentDetails
                      )
                    }
                    className={getInputClass(`${detail.id}-amount`)}
                  />
                  {fieldErrors[`${detail.id}-amount`] && (
                    <p className="mt-1 text-xs text-red-600">
                      {fieldErrors[`${detail.id}-amount`]}
                    </p>
                  )}
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    value={detail.paymentDate}
                    onChange={(e) =>
                      handleDetailChange(
                        detail.id,
                        "paymentDate",
                        e.target.value,
                        setPaymentDetails
                      )
                    }
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm sm:text-sm"
                  />
                </div>
                <div className="sm:col-span-1 flex items-center justify-end h-full pt-6">
                  {paymentDetails.length > 1 && (
                    <button type="button" onClick={() => removeDetail(detail.id, setPaymentDetails)}
                      className="p-1 text-red-500 hover:text-red-700" title="Remove">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {!isSingleRecordMode && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() =>
                  addDetail(setPaymentDetails, {
                    id: uuidv4(),
                    bankReferenceNumber: "",
                    amount: null,
                    paymentDate: new Date().toISOString().split("T")[0],
                  })
                }
                className="rounded-md bg-white px-2.5 py-1.5 text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50"
              >
                Add Payment
              </button>
            </div>
          )}
        </div>

        {/* Invoice Details Section */}
        {invoiceType === InvoiceType.SPECIFIC && (
          <div className="pb-8" onFocus={() => setCurrentStep(3)}>
            <h3 className="text-xl font-semibold text-gray-900">Invoice Details</h3>
            <div className="mt-4 mb-6 p-4 border rounded-lg bg-blue-50 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4">  
              <div className="font-medium text-sm text-gray-700">
                Invoices Count:{" "}
                <span className="font-bold text-gray-900">
                  {invoiceTotals.count}
                </span>
              </div>
              <div className="font-medium text-sm text-gray-700">
                Total Invoice Amt:{" "}
                <span className="font-bold text-gray-900">
                  {formatCurrency(invoiceTotals.totalInvoiceAmount)}
                </span>
              </div>
              <div className="font-medium text-sm text-gray-700">
                Total Amt Paid:{" "}
                <span className="font-bold text-gray-900">
                  {formatCurrency(invoiceTotals.totalInvoiceAmountPaid)}
                </span>
              </div>
              <div className="font-medium text-sm text-gray-700">
                Total TDS:{" "}
                <span className="font-bold text-gray-900">
                  {formatCurrency(invoiceTotals.totalTdsAmount)}
                </span>
              </div>
              <div className="font-medium text-sm text-gray-700">
                Total GST Withheld:{" "}
                <span className="font-bold text-gray-900">
                  {formatCurrency(invoiceTotals.totalGstWithheld)}
                </span>
              </div>
              <div className="font-medium text-sm text-gray-700">
                Total Amt Deducted:{" "}
                <span className="font-bold text-gray-900">
                  {formatCurrency(invoiceTotals.totalInvoiceAmountDeducted)}
                </span>
              </div>
            </div>
            <div className="mt-4 space-y-4">
              {invoiceDetails.map((detail) => (
                <div
                  key={detail.id}
                  className="grid grid-cols-12 gap-x-4 gap-y-4 items-start p-4 border rounded-lg last:border-b-0 bg-gray-50"
                >
                  <div className="col-span-12 sm:col-span-6 lg:col-span-2">
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Invoice No./Ref *
                    </label>
                    <input
                      type="text"
                      placeholder="DM2241305665"
                      value={detail.invoiceNumber}
                      onChange={(e) =>
                        handleDetailChange(
                          detail.id,
                          "invoiceNumber",
                          e.target.value,
                          setInvoiceDetails
                        )
                      }
                      className={getInputClass(`${detail.id}-invoiceNumber`)}
                    />
                    {fieldErrors[`${detail.id}-invoiceNumber`] && (
                      <p className="mt-1 text-xs text-red-600">
                        {fieldErrors[`${detail.id}-invoiceNumber`]}
                      </p>
                    )}
                  </div>
                  <div className="col-span-12 sm:col-span-6 lg:col-span-2">
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Invoice Amount
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={detail.invoiceAmount ?? ""}
                      onChange={(e) =>
                        handleDetailChange(
                          detail.id,
                          "invoiceAmount",
                          e.target.value ? parseFloat(e.target.value) : null,
                          setInvoiceDetails
                        )
                      }
                      className={getInputClass(`${detail.id}-invoiceAmount`)}
                    />
                    {fieldErrors[`${detail.id}-invoiceAmount`] && (
                      <p className="mt-1 text-xs text-red-600">
                        {fieldErrors[`${detail.id}-invoiceAmount`]}
                      </p>
                    )}
                  </div>
                  <div className="col-span-12 sm:col-span-6 lg:col-span-2">
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Invoice Amount Paid *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={detail.invoiceAmountPaid ?? ""}
                      onChange={(e) =>
                        handleDetailChange(
                          detail.id,
                          "invoiceAmountPaid",
                          e.target.value ? parseFloat(e.target.value) : null,
                          setInvoiceDetails
                        )
                      }
                      className={getInputClass(`${detail.id}-invoiceAmountPaid`)}
                    />
                    {fieldErrors[`${detail.id}-invoiceAmountPaid`] && (
                      <p className="mt-1 text-xs text-red-600">
                        {fieldErrors[`${detail.id}-invoiceAmountPaid`]}
                      </p>
                    )}
                  </div>
                  <div className="col-span-12 sm:col-span-6 lg:col-span-2">
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      TDS Amount
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={detail.tdsAmount ?? ""}
                      onChange={(e) =>
                        handleDetailChange(
                          detail.id,
                          "tdsAmount",
                          e.target.value ? parseFloat(e.target.value) : null,
                          setInvoiceDetails
                        )
                      }
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm sm:text-sm"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-6 lg:col-span-2">
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      GST Withheld
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={detail.gstWithheldAmount ?? ""}
                      onChange={(e) =>
                        handleDetailChange(
                          detail.id,
                          "gstWithheldAmount",
                          e.target.value ? parseFloat(e.target.value) : null,
                          setInvoiceDetails
                        )
                      }
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm sm:text-sm"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-6 lg:col-span-1">
                    <label className="block text-xs font-medium text-gray-700 mb-1">
                      Invoice Amt Deducted
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={detail.invoiceAmountDeducted ?? ""}
                      onChange={(e) =>
                        handleDetailChange(
                          detail.id,
                          "invoiceAmountDeducted",
                          e.target.value ? parseFloat(e.target.value) : null,
                          setInvoiceDetails
                        )
                      }
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm sm:text-sm"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-6 lg:col-span-1 flex items-center justify-end h-full">
                    {invoiceDetails.length > 1 && (
                      <button type="button" onClick={() => removeDetail(detail.id, setInvoiceDetails)}
                        className="p-1 text-red-500 hover:text-red-700" title="Remove">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {!isSingleRecordMode && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() =>
                    addDetail(setInvoiceDetails, {
                      id: uuidv4(),
                      invoiceNumber: "",
                      invoiceAmount: null,
                      invoiceAmountPaid: null,
                      tdsAmount: null,
                      gstWithheldAmount: null,
                      invoiceAmountDeducted: null,
                    })
                  }
                  className="rounded-md bg-white px-2.5 py-1.5 text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50"
                >
                  Add Invoice
                </button>
              </div>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-6 flex flex-col items-end gap-y-4">
          {formError && (
            <div className="rounded-md bg-red-50 p-4 w-full">
              <div className="flex">
                <div className="flex-shrink-0">
                  <svg
                    className="h-5 w-5 text-red-400"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                  >
                    <path
                      fillRule="evenodd"
                      d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                      clipRule="evenodd"
                    />
                  </svg>
                </div>
                <div className="ml-3">
                  <h3 className="text-sm font-medium text-red-800">
                    {formError}
                  </h3>
                </div>
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 gap-4 items-center pt-6 border-t border-gray-900/10">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="justify-self-start text-sm font-semibold leading-6 text-gray-900 px-4 py-2 rounded-md hover:bg-gray-100 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="justify-self-center rounded-md bg-white px-3.5 py-2.5 text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-100 transition-colors"
            >
              Clear Form
            </button>
            <button
              type="button"
              onClick={handlePreview}
              className="justify-self-end rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors"
            >
              Preview Form
            </button>
          </div>
        </div>
      </form>


      {isPreviewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black bg-opacity-60 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
            {/* Modal Header */}
            <div className="bg-gray-50 px-6 py-4 border-b border-gray-200 flex justify-between items-center">
              <h2 className="text-xl font-bold text-gray-800 mx-auto">
                Preview Form Details
              </h2>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="text-gray-400 hover:text-gray-500 transition-colors"
                title="Close Preview"
              >
                <span className="sr-only">Close</span>
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth="1.5" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Modal Content - Scrollable */}
            <div className="p-6 overflow-y-auto space-y-6">
              {/* Details Sections */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* General Info Card */}
                <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                  <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider mb-3 border-b pb-2">General Information</h3>
                  <dl className="grid grid-cols-1 gap-y-2">
                    <div className="flex justify-between"><dt className="text-sm text-gray-500">Invoice Type</dt><dd className="text-sm font-medium text-gray-900">{invoiceType}</dd></div>
                    <div className="flex justify-between"><dt className="text-sm text-gray-500">Entity</dt><dd className="text-sm font-medium text-gray-900">{entityCode}</dd></div>
                    <div className="flex justify-between"><dt className="text-sm text-gray-500">Bank Account</dt><dd className="text-sm font-medium text-gray-900">{bankAccount}</dd></div>
                    <div className="flex justify-between"><dt className="text-sm text-gray-500">Case Type</dt><dd className="text-sm font-medium text-gray-900">{caseType}</dd></div>
                  </dl>
                </div>

                {/* Customer & Division Card - Conditionally Rendered */}
                {isGeneralDetailsRequired && (
                  <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                    <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider mb-3 border-b pb-2">Assignment Details</h3>
                    <dl className="grid grid-cols-1 gap-y-2">
                      <div className="flex justify-between"><dt className="text-sm text-gray-500">Customer Details</dt><dd className="text-sm font-medium text-gray-900 text-right truncate ml-4">{customerCode} - {customerName}</dd></div>
                      <div className="flex justify-between"><dt className="text-sm text-gray-500">Division</dt><dd className="text-sm font-medium text-gray-900">{divisionCode}</dd></div>
                      <div className="flex justify-between"><dt className="text-sm text-gray-500">CCA</dt><dd className="text-sm font-medium text-gray-900">{creditControlArea}</dd></div>
                      <div className="flex justify-between"><dt className="text-sm text-gray-500">Profit Center</dt><dd className="text-sm font-medium text-gray-900">{profitCenter}</dd></div>
                    </dl>
                  </div>
                )}

              </div>

              {/* Payment Details Table */}
              <div>
                <h3 className="text-lg font-semibold text-gray-900 mb-2 px-1">Payment Details</h3>
                <div className="ring-1 ring-gray-200 rounded-lg overflow-hidden">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Bank Ref (UTR/Cheque)</th>
                        <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
                        <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {paymentDetails.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 text-sm text-gray-900">{p.bankReferenceNumber}</td>
                          <td className="px-3 py-2 text-sm text-gray-900">{p.paymentDate}</td>
                          <td className="px-3 py-2 text-sm text-gray-900 text-right">{formatCurrency(Number(p.amount) || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Invoice Details Table */}
              {invoiceType === InvoiceType.SPECIFIC && (
                <div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-2 px-1">Invoice Details</h3>
                  <div className="ring-1 ring-gray-200 rounded-lg overflow-hidden">
                    <table className="min-w-full divide-y divide-gray-200">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">Invoice No./Ref</th>
                          <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Invoice Amt</th>
                          <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Paid</th>
                          <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">TDS</th>
                          <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">GST</th>
                          <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">Deducted</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white">
                        {invoiceDetails.map((i) => (
                          <tr key={i.id}>
                            <td className="px-3 py-2 text-sm text-gray-900">{i.invoiceNumber}</td>
                            <td className="px-3 py-2 text-sm text-gray-500 text-right">{formatCurrency(Number(i.invoiceAmount) || 0)}</td>
                            <td className="px-3 py-2 text-sm font-medium text-gray-900 text-right">{formatCurrency(Number(i.invoiceAmountPaid) || 0)}</td>
                            <td className="px-3 py-2 text-sm text-gray-500 text-right">{formatCurrency(Number(i.tdsAmount) || 0)}</td>
                            <td className="px-3 py-2 text-sm text-gray-500 text-right hidden sm:table-cell">{formatCurrency(Number(i.gstWithheldAmount) || 0)}</td>
                            <td className="px-3 py-2 text-sm text-gray-500 text-right">{formatCurrency(Number(i.invoiceAmountDeducted) || 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Remark */}
              <div className="bg-yellow-50 p-4 rounded-lg border border-yellow-200">
                <span className="text-sm font-semibold text-yellow-800">Remark:</span>
                <span className="ml-2 text-sm text-yellow-900">{remark || "None"}</span>
              </div>

              {/* Error Display in Modal */}
              {formError && (
                <div className="rounded-md bg-red-50 p-4">
                  <div className="flex">
                    <div className="flex-shrink-0">
                      <svg className="h-5 w-5 text-red-400" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                      </svg>
                    </div>
                    <div className="ml-3">
                      <h3 className="text-sm font-medium text-red-800">{formError}</h3>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer - Centered Buttons */}
            <div className="bg-gray-50 px-6 py-4 border-t border-gray-200 flex justify-center gap-4">
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="px-6 py-2.5 rounded-md border border-gray-300 bg-white text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                Edit Details
              </button>
              <button
                type="button"
                onClick={handleFinalSubmit}
                disabled={isSubmitting}
                className="px-6 py-2.5 rounded-md bg-blue-600 text-sm font-semibold text-white shadow-sm hover:bg-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? "Submitting..." : "Submit to SAP"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Validation Popup */}
      {validationPopup.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-30">
          <div className="w-80 bg-white border border-red-200 rounded-xl shadow-2xl overflow-hidden">
          <div className="bg-red-500 px-4 py-2 flex items-center justify-between">
            <span className="text-white text-xs font-semibold uppercase tracking-wide">Missing Field</span>
            <span className="text-red-100 text-xs">{popupIndex + 1} / {validationPopup.length}</span>
          </div>
          <div className="px-4 py-4">
            <div className="flex items-start gap-3">
              <svg className="h-5 w-5 text-red-500 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p className="text-sm font-medium text-gray-800">{validationPopup[popupIndex]}</p>
            </div>
          </div>
          <div className="px-4 pb-3 flex justify-between items-center">
            <button
              type="button"
              onClick={() => setValidationPopup([])}
              className="text-xs text-gray-400 hover:text-gray-600"
            >Dismiss all</button>
            {popupIndex < validationPopup.length - 1 ? (
              <button
                type="button"
                onClick={() => setPopupIndex(i => i + 1)}
                className="text-xs font-semibold text-red-600 hover:text-red-800 flex items-center gap-1"
              >
                Next
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setValidationPopup([])}
                className="text-xs font-semibold text-green-600 hover:text-green-800"
              >Done</button>
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PaymentForm;
