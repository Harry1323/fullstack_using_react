import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { SubmissionTypeChart, StatusDistributionChart } from "./AdminCharts";
import { User, FormSubmission, InvoiceType } from "../types";

interface DashboardPageProps {
  user: User;
  onLogout: () => void;
}

interface UserActivity {
  email: string;
  login_time: string;
  logout_time: string | null;
}

interface BulkStatus {
  ref_id: string;
  status: string;
  document_number?: string | null;
  failure_reason?: string | null;
  queue_position?: number | null;
  utr_not_found?: boolean;
}

const formatCurrency = (amount: number | null | undefined): string => {
  if (amount === null || typeof amount === "undefined") {
    return "N/A";
  }
  return amount.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};



const SubmissionDetailsModal: React.FC<{
  submission: FormSubmission;
  onClose: () => void;
}> = ({ submission, onClose }) => {
  return (
    <div
      className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50"
      onClick={onClose}
    >
      <div
        className="relative top-20 mx-auto p-5 border w-full max-w-4xl shadow-lg rounded-md bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center border-b pb-3">
          <h3 className="text-2xl font-bold text-gray-900">
            Submission Details
          </h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        <div className="mt-4 max-h-[70vh] overflow-y-auto pr-4 space-y-6">
          {/* Header Details */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div>
              <strong>Reference ID:</strong>{" "}
              <span className="text-gray-700">{submission.id}</span>
            </div>
            <div>
              <strong>Status:</strong>{" "}
              <span
                className={`px-2 py-1 text-xs font-semibold rounded-full ${submission.status === "PROCESSED"
                  ? "bg-green-100 text-green-800"
                  : submission.status === "FAILED"
                    ? "bg-red-100 text-red-800"
                    : submission.status === "WAITING_UTR"
                      ? "bg-orange-100 text-orange-800"
                      : submission.status === "PROCESSING"
                        ? "bg-blue-100 text-blue-800"
                        : "bg-yellow-100 text-yellow-800"
                  }`}
              >
                {submission.status === "PROCESSED" ? "SUCCESS" : (submission.status || "SUBMITTED")}
              </span>
            </div>
            <div>
              <strong>Submitted At:</strong>{" "}
              <span className="text-gray-700">
                {new Date(submission.submittedAt).toLocaleString()}
              </span>
            </div>
            {submission.documentNumber && (
              <div>
                <strong>SAP Document:</strong>{" "}
                <span className="text-gray-700 font-mono">{submission.documentNumber}</span>
              </div>
            )}
            {submission.failureReason && (
              <div className="col-span-full">
                <strong>Failure Reason:</strong>{" "}
                <p className="text-red-600 font-medium bg-red-50 p-2 mt-1 rounded text-sm border border-red-200">
                  {submission.failureReason}
                </p>
              </div>
            )}
            {(submission.status === "PENDING" || submission.status === "WAITING_UTR") && submission.queuePosition !== undefined && (
              <div>
                <strong>Queue Position:</strong>{" "}
                <span className="text-blue-600 font-bold">#{submission.queuePosition ?? 'N/A'}</span>
              </div>
            )}
            {submission.utrNotFound && (submission.status === "SUBMITTED" || submission.status === "WAITING_UTR") && (
              <div className="col-span-full">
                <span className="text-orange-600 text-xs font-semibold uppercase tracking-wide">
                  Waiting for bank UTR match
                </span>
              </div>
            )}
            {!submission.utrNotFound && submission.status === "PENDING" && (
              <div className="col-span-full">
                <span className="text-green-600 text-xs font-semibold uppercase tracking-wide">
                  Bank UTR matched
                </span>
              </div>
            )}
            <div>
              <strong>Invoice Type:</strong>{" "}
              <span className="text-gray-700">{submission.invoiceType}</span>
            </div>
            <div>
              <strong>Entity:</strong>{" "}
              <span className="text-gray-700">{submission.entityCode}</span>
            </div>
            <div>
              <strong>Bank Account (GL):</strong>{" "}
              <span className="text-gray-700">{submission.bankAccount}</span>
            </div>
            {submission.customerCode && (
              <div>
                <strong>Customer Code:</strong>{" "}
                <span className="text-gray-700">{submission.customerCode}</span>
              </div>
            )}
            {submission.customerName && (
              <div>
                <strong>Customer Name:</strong>{" "}
                <span className="text-gray-700">{submission.customerName}</span>
              </div>
            )}
            {submission.divisionCode && (
              <div>
                <strong>Division Code:</strong>{" "}
                <span className="text-gray-700">{submission.divisionCode}</span>
              </div>
            )}
            {submission.caseType && (
              <div>
                <strong>Case Type:</strong>{" "}
                <span className="text-gray-700">{submission.caseType}</span>
              </div>
            )}
            {submission.creditControlArea && (
              <div>
                <strong>Credit Control Area:</strong>{" "}
                <span className="text-gray-700">
                  {submission.creditControlArea}
                </span>
              </div>
            )}
            {submission.profitCenter && (
              <div>
                <strong>Profit Center:</strong>{" "}
                <span className="text-gray-700">{submission.profitCenter}</span>
              </div>
            )}
            {submission.remark && (
              <div className="col-span-full">
                <strong>Remark:</strong>{" "}
                <p className="text-gray-700 mt-1 p-2 bg-gray-50 rounded-md">
                  {submission.remark}
                </p>
              </div>
            )}
          </div>

          {/* Payment Details */}
          {submission.paymentDetails && (
            <div>
              <h4 className="text-lg font-semibold text-gray-800 border-t pt-4 mt-4">
                Payment Details
              </h4>
              <ul className="divide-y divide-gray-200 mt-2">
                {submission.paymentDetails.map((p, idx) => (
                  <li
                    key={p.id || idx}
                    className="py-2 grid grid-cols-3 gap-4 text-sm"
                  >
                    <div>
                      <strong>Ref:</strong> {p.bankReferenceNumber}
                    </div>
                    <div>
                      <strong>Amount:</strong> {formatCurrency(p.amount)}
                    </div>
                    <div>
                      <strong>Date:</strong> {p.paymentDate}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Invoice Details */}
          {submission.invoiceDetails &&
            submission.invoiceDetails.length > 0 && (
              <div>
                <h4 className="text-lg font-semibold text-gray-800 border-t pt-4 mt-4">
                  Invoice Details
                </h4>
                <ul className="divide-y divide-gray-200 mt-2">
                  {submission.invoiceDetails.map((i, idx) => (
                    <li
                      key={i.id || idx}
                      className="py-2 grid grid-cols-1 sm:grid-cols-3 md:grid-cols-6 gap-4 text-sm"
                    >
                      <div>
                        <strong>Invoice #:</strong> {i.invoiceNumber}
                      </div>
                      <div>
                        <strong>Invoice Amt:</strong>{" "}
                        {formatCurrency(i.invoiceAmount)}
                      </div>
                      <div>
                        <strong>Amt Paid:</strong>{" "}
                        {formatCurrency(i.invoiceAmountPaid)}
                      </div>
                      <div>
                        <strong>TDS Amount:</strong>{" "}
                        {formatCurrency(i.tdsAmount)}
                      </div>
                      <div>
                        <strong>GST Withheld:</strong>{" "}
                        {formatCurrency(i.gstWithheldAmount)}
                      </div>
                      <div>
                        <strong>Amt Deducted:</strong>{" "}
                        {formatCurrency(i.invoiceAmountDeducted)}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
        </div>
        <div className="mt-6 text-right">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

const DashboardPage: React.FC<DashboardPageProps> = ({ user, onLogout }) => {
  const [selectedSubmission, setSelectedSubmission] =
    useState<FormSubmission | null>(null);
  const [submissions, setSubmissions] = useState<FormSubmission[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState<"ALL" | "30_DAYS" | "3_MONTHS" | "6_MONTHS" | "CUSTOM">("ALL");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [userActivities, setUserActivities] = useState<UserActivity[]>([]);
  const [actionsCollapsed, setActionsCollapsed] = useState(false);
  const [toast, setToast] = useState("");
  const location = useLocation();

  // Success toast from form submission
  useEffect(() => {
    if ((location.state as any)?.submitted) {
      setToast("Payment form submitted successfully!");
      window.history.replaceState({}, "");
      const t = setTimeout(() => setToast(""), 4000);
      return () => clearTimeout(t);
    }
  }, []);

  // Auto Logout on Tab Close
  useEffect(() => {
    const handleUnload = () => {
      const token = localStorage.getItem("token");
      if (token && user.email) {
        const blob = new Blob([JSON.stringify({ email: user.email })], { type: 'application/json' });
        navigator.sendBeacon('/api/auth/logout', blob);
      }
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, [user.email]);

  // Fetch User Activity (Admin Only)
  useEffect(() => {
    if (user.role === 'ADMIN') {
      const fetchActivity = async () => {
        try {
          const token = localStorage.getItem("token");
          const res = await fetch("/api/auth/activity", {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = await res.json();
            setUserActivities(data);
          }
        } catch (err) {
          console.error("Failed to fetch user activity", err);
        }
      };
      fetchActivity();
    }
  }, [user.role]);

  const handleExport = () => {
    const csvContent = [
      ["Reference ID", "Status", "Entity", "Type", "Customer", "Submitted At"],
      ...filteredSubmissions.map(sub => [
        sub.id,
        sub.status,
        sub.entityCode,
        sub.invoiceType,
        sub.customerName || "",
        new Date(sub.submittedAt).toLocaleString()
      ])
    ].map(e => e.join(",")).join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    if (link.download !== undefined) {
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", `submissions_export_${new Date().toISOString().split('T')[0]}.csv`);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };



  // Current Date State
  const [currentTime, setCurrentTime] = useState(new Date());

  const navigate = useNavigate();


  useEffect(() => {
    // Timer for updating clock
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const fetchSubmissions = async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch("/api/forms", {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (res.status === 401 || res.status === 403) {
          onLogout();
          return;
        }

        if (res.ok) {
          const data = await res.json();
          setSubmissions(data);
        }
      } catch (err) {
        console.error("Failed to load submissions", err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchSubmissions();
  }, [onLogout]);

  // Status Polling: refresh in-progress records (UI gets live queue position + status)
  useEffect(() => {
    const activeRefIds = submissions
      .filter((sub) => !["PROCESSED", "FAILED"].includes(sub.status))
      .map((sub) => sub.id);

    if (activeRefIds.length === 0) return;

    let isCancelled = false;

    const pollStatuses = async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch("/api/forms/status/bulk", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ refIds: activeRefIds }),
        });

        if (res.ok) {
          const updates = await res.json();
          if (isCancelled) return;

          setSubmissions((prev) =>
            prev.map((sub) => {
              const update = (updates as BulkStatus[]).find((u) => u.ref_id === sub.id);
              if (!update) return sub;
              return {
                ...sub,
                status: update.status || sub.status,
                documentNumber: update.document_number ?? sub.documentNumber,
                failureReason: update.failure_reason ?? sub.failureReason,
                queuePosition: update.queue_position,
                utrNotFound: update.utr_not_found ?? sub.utrNotFound,
              };
            })
          );
        }
      } catch (err) {
        if (!isCancelled) {
          console.error("Status polling error:", err);
        }
      }
    };

    // Immediate poll + interval
    pollStatuses();
    const pollTimer = setInterval(pollStatuses, 5000);

    return () => {
      isCancelled = true;
      clearInterval(pollTimer);
    };
  }, [submissions]);

  const filteredSubmissions = submissions.filter((sub) => {
    const query = searchQuery.toLowerCase();
    const formattedDate = new Date(sub.submittedAt).toLocaleString().toLowerCase();

    return (
      sub.id.toLowerCase().includes(query) ||
      (sub.entityCode || "").toLowerCase().includes(query) ||
      (sub.invoiceType || "").toLowerCase().includes(query) ||
      (sub.customerName || "").toLowerCase().includes(query) ||
      (sub.customerCode || "").toLowerCase().includes(query) ||
      (sub.status || "").toLowerCase().includes(query) ||
      (sub.userEmail || "").toLowerCase().includes(query) ||
      formattedDate.includes(query)
    );
  });

  const getFilteredByDate = () => {
    let filtered = filteredSubmissions;
    const now = new Date();

    if (dateFilter === "30_DAYS") {
      const daysAgo = new Date();
      daysAgo.setDate(now.getDate() - 30);
      filtered = filtered.filter(s => new Date(s.submittedAt) >= daysAgo);
    } else if (dateFilter === "3_MONTHS") {
      const monthsAgo = new Date();
      monthsAgo.setMonth(now.getMonth() - 3);
      filtered = filtered.filter(s => new Date(s.submittedAt) >= monthsAgo);
    } else if (dateFilter === "6_MONTHS") {
      const monthsAgo = new Date();
      monthsAgo.setMonth(now.getMonth() - 6);
      filtered = filtered.filter(s => new Date(s.submittedAt) >= monthsAgo);
    } else if (dateFilter === "CUSTOM" && customStartDate && customEndDate) {
      const start = new Date(customStartDate);
      const end = new Date(customEndDate);
      end.setHours(23, 59, 59); // Include the whole end day
      filtered = filtered.filter(s => {
        const d = new Date(s.submittedAt);
        return d >= start && d <= end;
      });
    }
    return filtered;
  };

  const displayedSubmissions = getFilteredByDate();

  // Pagination Logic
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, dateFilter, customStartDate, customEndDate]);

  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = displayedSubmissions.slice(indexOfFirstItem, indexOfLastItem);
  const totalPages = Math.ceil(displayedSubmissions.length / itemsPerPage);

  const paginate = (pageNumber: number) => setCurrentPage(pageNumber);

  // Stat card counts
  const statTotal = submissions.length;
  const statPending = submissions.filter(s => s.status === "PENDING" || s.status === "WAITING_UTR" || s.status === "PROCESSING").length;
  const statProcessed = submissions.filter(s => s.status === "PROCESSED").length;
  const statFailed = submissions.filter(s => s.status === "FAILED").length;

  return (
    <>
      {/* Success Toast */}
      {toast && (
        <div className="fixed top-6 right-6 z-50 flex items-center gap-3 bg-green-600 text-white px-5 py-3 rounded-lg shadow-xl animate-pulse">
          <svg className="h-5 w-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
          <span className="text-sm font-medium">{toast}</span>
          <button onClick={() => setToast("")} className="ml-2 text-white hover:text-green-200">✕</button>
        </div>
      )}

      {selectedSubmission && (
        <SubmissionDetailsModal
          submission={selectedSubmission}
          onClose={() => setSelectedSubmission(null)}
        />
      )}
      <div className="space-y-8">

        {/* Top Header with Date/Time */}
        <div className="bg-white p-6 rounded-xl shadow-lg flex flex-col md:flex-row justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">
              Welcome, {user.role === "ADMIN" ? "Admin" : user.email.split("@")[0]}!
            </h1>
            <p className="mt-1 text-gray-500">
              {user.role === "ADMIN" ? "Dashboard Overview" : "Manage your payment submissions"}
            </p>
          </div>
          <div className="mt-4 md:mt-0 text-right">
            <div className="text-2xl font-mono text-blue-600 font-bold">
              {currentTime.toLocaleTimeString()}
            </div>
            <div className="text-gray-500 font-medium">
              {currentTime.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            </div>
          </div>
        </div>


        {/* Admin Charts Section */}
        {user.role === "ADMIN" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <SubmissionTypeChart submissions={currentItems} />
            <StatusDistributionChart submissions={currentItems} />
          </div>
        )}

        {/* User Activity Section (Admin Only) */}
        {/* {user.role === "ADMIN" && (
          <div className="bg-white p-6 rounded-xl shadow-lg">
            <h3 className="text-xl font-bold text-gray-800 mb-4">User Activity Tracker</h3>
            <div className="overflow-x-auto max-h-64">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">User</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Login Time</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Logout Time</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {userActivities.map((activity, idx) => (
                    <tr key={idx}>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{activity.email}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{activity.login_time ? new Date(activity.login_time).toLocaleString() : '-'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{activity.logout_time ? new Date(activity.logout_time).toLocaleString() : 'Active / Session Closed'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )} */}

        {/* Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl shadow p-5 flex items-center gap-4">
            <div className="p-3 bg-blue-100 rounded-full"><svg className="h-6 w-6 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg></div>
            <div><p className="text-xs text-gray-500 font-medium uppercase tracking-wide">Total</p><p className="text-2xl font-bold text-gray-900">{statTotal}</p></div>
          </div>
          <div className="bg-white rounded-xl shadow p-5 flex items-center gap-4">
            <div className="p-3 bg-yellow-100 rounded-full"><svg className="h-6 w-6 text-yellow-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg></div>
            <div><p className="text-xs text-gray-500 font-medium uppercase tracking-wide">Pending</p><p className="text-2xl font-bold text-yellow-600">{statPending}</p></div>
          </div>
          <div className="bg-white rounded-xl shadow p-5 flex items-center gap-4">
            <div className="p-3 bg-green-100 rounded-full"><svg className="h-6 w-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg></div>
            <div><p className="text-xs text-gray-500 font-medium uppercase tracking-wide">Processed</p><p className="text-2xl font-bold text-green-600">{statProcessed}</p></div>
          </div>
          <div className="bg-white rounded-xl shadow p-5 flex items-center gap-4">
            <div className="p-3 bg-red-100 rounded-full"><svg className="h-6 w-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg></div>
            <div><p className="text-xs text-gray-500 font-medium uppercase tracking-wide">Failed</p><p className="text-2xl font-bold text-red-600">{statFailed}</p></div>
          </div>
        </div>

        {/* Action Cards — collapsible */}
        <div className="bg-white rounded-xl shadow-lg">
          <button
            onClick={() => setActionsCollapsed(p => !p)}
            className="w-full flex items-center justify-between px-8 py-4 text-left"
          >
            <span className="font-semibold text-gray-700">New Submission</span>
            <svg className={`h-5 w-5 text-gray-400 transition-transform ${actionsCollapsed ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {!actionsCollapsed && (
          <div className="px-8 pb-8">
          <p className="text-gray-600 text-sm mb-6">Choose an option below to start linking payments to invoices.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div
              onClick={() => navigate("/form")}
              className="group relative p-6 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer transition-all duration-300 transform hover:scale-105"
            >
              <div className="flex items-center">
                <div className="p-3 bg-blue-200 rounded-full">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-8 w-8 text-blue-700"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
                    />
                  </svg>
                </div>
                <div className="ml-4">
                  <h2 className="text-xl font-semibold text-gray-800">
                    Fill Payment Form
                  </h2>
                  <p className="text-gray-600 mt-1">
                    Manually enter payment and invoice details.
                  </p>
                </div>
              </div>
            </div>
            <div
              onClick={() => navigate("/upload")}
              className="group relative p-6 bg-green-50 rounded-lg hover:bg-green-100 cursor-pointer transition-all duration-300 transform hover:scale-105"
            >
              <div className="flex items-center">
                <div className="p-3 bg-green-200 rounded-full">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-8 w-8 text-green-700"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                    />
                  </svg>
                </div>
                <div className="ml-4">
                  <h2 className="text-xl font-semibold text-gray-800">
                    Upload Payment Advise
                  </h2>
                  <p className="text-gray-600 mt-1">
                    Let AI extract data from your PDF or image file.
                  </p>
                </div>
              </div>
            </div>
          </div>
          </div>
          )}
        </div>

        <div className="p-8 bg-white rounded-xl shadow-lg">
          <div className="flex flex-col sm:flex-row justify-between items-center mb-6">
            <h2 className="text-2xl font-bold text-gray-900">
              {user.role === 'ADMIN' ? 'All Submissions' : 'Your Submissions'}
            </h2>
            <span className="mt-2 sm:mt-0 text-xs font-semibold text-green-700 bg-green-50 border border-green-200 px-3 py-1 rounded-full">
              Live status Auto update
            </span>
            <div className="mt-4 sm:mt-0 relative w-full sm:w-64">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <svg
                  className="h-5 w-5 text-gray-400"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>
              </div>
              <input
                type="text"
                placeholder="Search submissions..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="block w-full pl-10 pr-3 py-2 border border-gray-300 rounded-md leading-5 bg-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 sm:text-sm"
              />
            </div>
          </div>

          {/* Date Filter & Export Controls */}
          {/* <div className="flex flex-wrap items-center gap-4 mb-4">
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as any)}
              className="border-gray-300 rounded-md text-sm focus:ring-blue-500 focus:border-blue-500"
            >
              <option value="ALL">All Time</option>
              <option value="30_DAYS">Last 30 Days</option>
              <option value="3_MONTHS">Last 3 Months</option>
              <option value="6_MONTHS">Last 6 Months</option>
              <option value="CUSTOM">Custom Range</option>
            </select>

            {dateFilter === "CUSTOM" && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="border-gray-300 rounded-md text-sm"
                />
                <span className="text-gray-500">-</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="border-gray-300 rounded-md text-sm"
                />
              </div>
            )}

            {<button
              onClick={handleExport}
              className="ml-auto inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
            >
              <svg className="-ml-1 mr-2 h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Export CSV
            </button> }
          </div> */}

          <div className="mt-4 flow-root">
            <div className="-mx-4 -my-2 overflow-x-auto sm:-mx-6 lg:-mx-8">
              <div className="inline-block min-w-full py-2 align-middle sm:px-6 lg:px-8">
                {isLoading ? (
                  <div className="text-center py-10 text-gray-500">
                    Loading submissions...
                  </div>
                ) : displayedSubmissions.length > 0 ? (
                  <table className="min-w-full divide-y divide-gray-300">
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          className="py-3.5 pl-4 pr-3 text-left text-sm font-semibold text-gray-900 sm:pl-0"
                        >
                          Reference ID
                        </th>
                        <th
                          scope="col"
                          className="px-3 py-3.5 text-left text-sm font-semibold text-gray-900"
                        >
                          Status
                        </th>
                        <th
                          scope="col"
                          className="px-3 py-3.5 text-left text-sm font-semibold text-gray-900"
                        >
                          Entity
                        </th>
                        <th
                          scope="col"
                          className="px-3 py-3.5 text-left text-sm font-semibold text-gray-900"
                        >
                          Type
                        </th>
                        <th
                          scope="col"
                          className="px-3 py-3.5 text-left text-sm font-semibold text-gray-900"
                        >
                          Customer
                        </th>
                        {user.role === "ADMIN" && (
                          <th
                            scope="col"
                            className="px-3 py-3.5 text-left text-sm font-semibold text-gray-900"
                          >
                            Submitted By
                          </th>
                        )}
                        <th
                          scope="col"
                          className="px-3 py-3.5 text-left text-sm font-semibold text-gray-900"
                        >
                          Submitted At
                        </th>
                        <th
                          scope="col"
                          className="relative py-3.5 pl-3 pr-4 sm:pr-0"
                        >
                          <span className="sr-only">View</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {currentItems.map((sub) => (
                        <tr
                          key={sub.id}
                          onClick={() => setSelectedSubmission(sub)}
                          className="hover:bg-gray-50 cursor-pointer transition-colors"
                        >
                          <td className="whitespace-nowrap py-4 pl-4 pr-3 text-sm font-medium text-gray-900 sm:pl-0">
                            {sub.id}
                          </td>
                          <td className="whitespace-nowrap px-3 py-4 text-sm">
                            <span
                              className={`px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full ${sub.status === "PROCESSED"
                                ? "bg-green-100 text-green-800"
                                : sub.status === "FAILED"
                                  ? "bg-red-100 text-red-800"
                                  : sub.status === "WAITING_UTR"
                                    ? "bg-orange-100 text-orange-800"
                                    : sub.status === "PROCESSING"
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-yellow-100 text-yellow-800"
                                }`}
                            >
                              {sub.status === "PROCESSED" ? "SUCCESS" : (sub.status || "SUBMITTED")}
                            </span>
                            {sub.queuePosition && sub.status === "PENDING" && (
                              <div className="text-[11px] text-blue-700 mt-1">
                                Queue Position #{sub.queuePosition}
                              </div>
                            )}
                            {sub.failureReason && sub.status === "FAILED" && (
                              <div className="text-[11px] text-red-600 font-medium mt-1 truncate max-w-[200px]" title={sub.failureReason}>
                                {sub.failureReason}
                              </div>
                            )}
                            {sub.utrNotFound && (sub.status === "SUBMITTED" || sub.status === "WAITING_UTR") && (
                              <div className="text-[11px] text-orange-600 mt-1">
                                Waiting for bank UTR match
                              </div>
                            )}
                            {!sub.utrNotFound && sub.status === "PENDING" && (
                              <div className="text-[11px] text-green-700 mt-1">
                                Bank UTR matched
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-500">
                            {sub.entityCode}
                          </td>
                          <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-500">
                            {sub.invoiceType}
                          </td>
                          <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-500">
                            {sub.customerName || "N/A"}
                          </td>
                          {user.role === "ADMIN" && (
                            <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-500">
                              {sub.userEmail || "N/A"}
                            </td>
                          )}
                          <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-500">
                            {new Date(sub.submittedAt).toLocaleString()}
                          </td>
                          <td className="relative whitespace-nowrap py-4 pl-3 pr-4 text-right text-sm font-medium sm:pr-0">
                            <span className="text-indigo-600 group-hover:text-indigo-900">
                              View Details
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="text-center py-10">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="mx-auto h-12 w-12 text-gray-200"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 13h6m-3-3v6m-9 1V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"
                      />
                    </svg>
                    <h3 className="mt-2 text-sm font-medium text-gray-900">
                      No submissions found
                    </h3>
                    <p className="mt-1 text-sm text-gray-500">
                      {submissions.length === 0
                        ? "Get started by filling a form or uploading a document."
                        : "Try adjusting your search terms."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Pagination Controls */}
          {displayedSubmissions.length > 0 && (
            <div className="flex flex-col sm:flex-row justify-between items-center mt-4 pt-4 border-t border-gray-200">
              <div className="text-sm text-gray-700">
                Showing <span className="font-medium">{indexOfFirstItem + 1}</span> to <span className="font-medium">{Math.min(indexOfLastItem, displayedSubmissions.length)}</span> of <span className="font-medium">{displayedSubmissions.length}</span> results
              </div>
              <div className="flex space-x-2 mt-2 sm:mt-0">
                <button
                  onClick={() => paginate(currentPage - 1)}
                  disabled={currentPage === 1}
                  className={`px-3 py-1 border rounded-md text-sm font-medium ${currentPage === 1 ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
                >
                  Previous
                </button>
                {[...Array(totalPages)].map((_, i) => {
                  // Logic to show limited page numbers: First, Last, Current, and neighbors
                  if (totalPages > 7) {
                    if (i === 0 || i === totalPages - 1 || (i >= currentPage - 2 && i <= currentPage)) {
                      return (
                        <button
                          key={i + 1}
                          onClick={() => paginate(i + 1)}
                          className={`px-3 py-1 border rounded-md text-sm font-medium ${currentPage === i + 1 ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
                        >
                          {i + 1}
                        </button>
                      );
                    } else if (i === 1 || i === totalPages - 2) {
                      return <span key={i} className="px-2 self-center">...</span>;
                    } else {
                      return null;
                    }
                  }
                  return (
                    <button
                      key={i + 1}
                      onClick={() => paginate(i + 1)}
                      className={`px-3 py-1 border rounded-md text-sm font-medium ${currentPage === i + 1 ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
                <button
                  onClick={() => paginate(currentPage + 1)}
                  disabled={currentPage === totalPages}
                  className={`px-3 py-1 border rounded-md text-sm font-medium ${currentPage === totalPages ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
};

export default DashboardPage;
