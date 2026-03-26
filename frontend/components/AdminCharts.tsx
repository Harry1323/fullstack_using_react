import React, { useState } from "react";
import {
    PieChart,
    Pie,
    Cell,
    Tooltip,
    Legend,
    ResponsiveContainer,
} from "recharts";
import { FormSubmission, InvoiceType } from "../types";

// const COLORS = ["#0088FE", "#00C49F", "#FFBB28", "#FF8042", "#8884d8"];

interface AdminChartsProps {
    submissions: FormSubmission[];
}

// submission type stats

export const SubmissionTypeChart: React.FC<AdminChartsProps> = ({ submissions }) => {
    // const getData = () => {
    //     const counts: Record<string, number> = {
    //         [InvoiceType.SPECIFIC]: 0,
    //         [InvoiceType.OUTSTANDING]: 0,
    //         [InvoiceType.ADVANCE]: 0,
    //     };

    //     submissions.forEach((sub) => {
    //         if (counts[sub.invoiceType] !== undefined) {
    //             counts[sub.invoiceType]++;
    //         }
    //     });

    //     return Object.entries(counts)
    //         .filter(([_, value]) => value > 0)
    //         .map(([name, value]) => ({ name, value }));
    // };

    // return (
    //     <div className="bg-white p-6 rounded-xl shadow-lg">
    //         <h3 className="text-lg font-bold text-gray-800 mb-4">
    //             Submissions by Payment Type
    //         </h3>
    //         <div className="h-64">
    //             <ResponsiveContainer width="100%" height="100%">
    //                 <PieChart>
    //                     <Pie
    //                         data={getData()}
    //                         cx="50%"
    //                         cy="50%"
    //                         outerRadius={80}
    //                         fill="#8884d8"
    //                         dataKey="value"
    //                     >
    //                         {getData().map((entry, index) => (
    //                             <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
    //                         ))}
    //                     </Pie>
    //                     <Tooltip />
    //                     <Legend />
    //                 </PieChart>
    //             </ResponsiveContainer>
    //         </div>
    //     </div>
    // );

    // const getData = () => {
    //     const counts: Record<string, number> = {
    //         [InvoiceType.SPECIFIC]: 0,
    //         [InvoiceType.OUTSTANDING]: 0,
    //         [InvoiceType.ADVANCE]: 0,
    //     };

    //     submissions.forEach((sub) => {
    //         if (counts[sub.invoiceType] !== undefined) {
    //             counts[sub.invoiceType]++;
    //         }
    //     });

    //     return Object.entries(counts)
    //         .filter(([_, value]) => value > 0)
    //         .map(([name, value]) => ({ name, value }));
    // };

    // return (
    //     <div className="bg-white p-6 rounded-xl shadow-lg">
    //         <h3 className="text-lg font-bold text-gray-800 mb-4">
    //             Submissions by Payment Type
    //         </h3>
    //         <div className="h-64">
    //             <ResponsiveContainer width="100%" height="100%">
    //                 <PieChart>
    //                     <Pie
    //                         data={getData()}
    //                         cx="50%"
    //                         cy="50%"
    //                         outerRadius={80}
    //                         fill="#8884d8"
    //                         dataKey="value"
    //                     >
    //                         {getData().map((entry, index) => (
    //                             <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
    //                         ))}
    //                     </Pie>
    //                     <Tooltip />
    //                     <Legend />
    //                 </PieChart>
    //             </ResponsiveContainer>
    //         </div>
    //     </div>
    // );
};

// submission status

export const StatusDistributionChart: React.FC<AdminChartsProps> = ({ submissions }) => {
    // const [statusTimeFilter, setStatusTimeFilter] = useState<"WEEK" | "MONTH" | "YEAR">("WEEK");

    // const getData = () => {
    //     const now = new Date();
    //     let filterDate = new Date();

    //     if (statusTimeFilter === "WEEK") {
    //         filterDate.setDate(now.getDate() - 7);
    //     } else if (statusTimeFilter === "MONTH") {
    //         filterDate.setMonth(now.getMonth() - 1);
    //     } else if (statusTimeFilter === "YEAR") {
    //         filterDate.setFullYear(now.getFullYear() - 1);
    //     }

    //     const filtered = submissions.filter(
    //         (sub) => new Date(sub.submittedAt) >= filterDate
    //     );

    //     const counts = {
    //         PROCESSED: 0,
    //         FAILED: 0,
    //         SUBMITTED: 0,
    //     };

    //     filtered.forEach((sub) => {
    //         const status = sub.status || "SUBMITTED";
    //         if (counts[status] !== undefined) {
    //             counts[status]++;
    //         } else {
    //             counts["SUBMITTED"]++;
    //         }
    //     });

    //     return [
    //         { name: "Processed", value: counts.PROCESSED },
    //         { name: "Failed", value: counts.FAILED },
    //         { name: "Submitted (Pending)", value: counts.SUBMITTED },
    //     ].filter((item) => item.value > 0);
    // };

    // return (
    //     <div className="bg-white p-6 rounded-xl shadow-lg">
    //         <div className="flex justify-between items-center mb-4">
    //             <h3 className="text-lg font-bold text-gray-800">
    //                 Processing Status
    //             </h3>
    //             <div className="flex space-x-2">
    //                 {(["WEEK", "MONTH", "YEAR"] as const).map((filter) => (
    //                     <button
    //                         key={filter}
    //                         onClick={() => setStatusTimeFilter(filter)}
    //                         className={`px-3 py-1 text-xs rounded-full border ${statusTimeFilter === filter
    //                             ? "bg-blue-600 text-white border-blue-600"
    //                             : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
    //                             }`}
    //                     >
    //                         {filter}
    //                     </button>
    //                 ))}
    //             </div>
    //         </div>
    //         <div className="h-64">
    //             <ResponsiveContainer width="100%" height="100%">
    //                 <PieChart>
    //                     <Pie
    //                         data={getData()}
    //                         cx="50%"
    //                         cy="50%"
    //                         innerRadius={60}
    //                         outerRadius={80}
    //                         paddingAngle={5}
    //                         dataKey="value"
    //                     >
    //                         {getData().map((entry, index) => (
    //                             <Cell
    //                                 key={`cell-${index}`}
    //                                 fill={entry.name === 'Processed' ? '#10B981' : entry.name === 'Failed' ? '#EF4444' : '#F59E0B'}
    //                             />
    //                         ))}
    //                     </Pie>
    //                     <Tooltip />
    //                     <Legend />
    //                 </PieChart>
    //             </ResponsiveContainer>
    //         </div>
    //     </div>
    // );

    // const [statusTimeFilter, setStatusTimeFilter] = useState<"WEEK" | "MONTH" | "YEAR">("WEEK");

    // const getData = () => {
    //     const now = new Date();
    //     let filterDate = new Date();

    //     if (statusTimeFilter === "WEEK") {
    //         filterDate.setDate(now.getDate() - 7);
    //     } else if (statusTimeFilter === "MONTH") {
    //         filterDate.setMonth(now.getMonth() - 1);
    //     } else if (statusTimeFilter === "YEAR") {
    //         filterDate.setFullYear(now.getFullYear() - 1);
    //     }

    //     const filtered = submissions.filter(
    //         (sub) => new Date(sub.submittedAt) >= filterDate
    //     );

    //     const counts: Record<string, number> = {
    //         PROCESSED: 0,
    //         FAILED: 0,
    //         SUBMITTED: 0,
    //     };

    //     filtered.forEach((sub) => {
    //         const status = sub.status || "SUBMITTED";
    //         if (counts[status] !== undefined) {
    //             counts[status]++;
    //         } else {
    //             counts["SUBMITTED"]++;
    //         }
    //     });

    //     return [
    //         { name: "Processed", value: counts.PROCESSED },
    //         { name: "Failed", value: counts.FAILED },
    //         { name: "Submitted (Pending)", value: counts.SUBMITTED },
    //     ].filter((item) => item.value > 0);
    // };

    // return (
    //     <div className="bg-white p-6 rounded-xl shadow-lg">
    //         <div className="flex justify-between items-center mb-4">
    //             <h3 className="text-lg font-bold text-gray-800">
    //                 Processing Status
    //             </h3>
    //             <div className="flex space-x-2">
    //                 {(["WEEK", "MONTH", "YEAR"] as const).map((filter) => (
    //                     <button
    //                         key={filter}
    //                         onClick={() => setStatusTimeFilter(filter)}
    //                         className={`px-3 py-1 text-xs rounded-full border ${statusTimeFilter === filter
    //                             ? "bg-blue-600 text-white border-blue-600"
    //                             : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
    //                             }`}
    //                     >
    //                         {filter}
    //                     </button>
    //                 ))}
    //             </div>
    //         </div>
    //         <div className="h-64">
    //             <ResponsiveContainer width="100%" height="100%">
    //                 <PieChart>
    //                     <Pie
    //                         data={getData()}
    //                         cx="50%"
    //                         cy="50%"
    //                         innerRadius={60}
    //                         outerRadius={80}
    //                         paddingAngle={5}
    //                         dataKey="value"
    //                     >
    //                         {getData().map((entry, index) => (
    //                             <Cell
    //                                 key={`cell-${index}`}
    //                                 fill={entry.name === 'Processed' ? '#10B981' : entry.name === 'Failed' ? '#EF4444' : '#F59E0B'}
    //                             />
    //                         ))}
    //                     </Pie>
    //                     <Tooltip />
    //                     <Legend />
    //                 </PieChart>
    //             </ResponsiveContainer>
    //         </div>
    //     </div>
    // );
};
