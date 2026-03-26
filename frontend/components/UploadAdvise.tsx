import React, { useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { extractDataFromAdvise } from "../services/geminiService";

interface UploadAdviseProps {
  // No props needed now
}

const Spinner: React.FC = () => (
  <svg
    className="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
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
);

const UploadAdvise: React.FC<UploadAdviseProps> = () => {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [progressStep, setProgressStep] = useState("");

  const PROGRESS_STEPS = [
    "Reading document...",
    "Extracting payment details...",
    "Identifying invoice data...",
    "Finalizing results...",
  ];

  const validateFile = (selectedFile: File): boolean => {
    if (selectedFile.size > 10 * 1024 * 1024) {
      // 10MB limit
      setError("File size cannot exceed 10MB.");
      return false;
    }

    const validTypes = [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/jpg",
    ];
    if (!validTypes.includes(selectedFile.type)) {
      setError("Invalid file type. Only PDF, JPG, and PNG are allowed.");
      return false;
    }
    return true;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selectedFile = e.target.files[0];
      if (validateFile(selectedFile)) {
        setFile(selectedFile);
        setError("");
      }
    }
  };

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setIsDragging(true);
    } else if (e.type === "dragleave") {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const selectedFile = e.dataTransfer.files[0];
      if (validateFile(selectedFile)) {
        setFile(selectedFile);
        setError("");
      }
    }
  }, []);

  const handleProcessFile = async () => {
    if (!file) {
      setError("Please select a file to upload.");
      return;
    }
    setError("");
    setLoading(true);
    setProgressStep(PROGRESS_STEPS[0]);
    let stepIdx = 0;
    const stepTimer = setInterval(() => {
      stepIdx = Math.min(stepIdx + 1, PROGRESS_STEPS.length - 1);
      setProgressStep(PROGRESS_STEPS[stepIdx]);
    }, 1800);
    try {
      const data = await extractDataFromAdvise(file);
      navigate("/form", { state: { initialData: data } });
    } catch (err: any) {
      setError(err.message || "An unknown error occurred.");
    } finally {
      clearInterval(stepTimer);
      setLoading(false);
      setProgressStep("");
    }
  };

  return (
    <div className="max-w-4xl mx-auto bg-white p-8 rounded-xl shadow-lg text-center">
      <h2 className="text-3xl font-bold text-gray-900">
        Upload Payment Advise
      </h2>
      <p className="mt-2 text-gray-600">
        Let AI pre-fill the form for you. Supports PDF, JPG, and PNG files.
      </p>

      <div className="mt-8">
        <div
          className={`flex justify-center px-6 py-12 border-2 border-dashed rounded-md transition-colors duration-200 ${isDragging ? "border-blue-500 bg-blue-50" : "border-gray-300"
            }`}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
        >
          <div className="space-y-1 text-center pointer-events-none">
            <svg
              className={`mx-auto h-12 w-12 transition-colors duration-200 ${isDragging ? "text-blue-500" : "text-gray-400"
                }`}
              stroke="currentColor"
              fill="none"
              viewBox="0 0 48 48"
              aria-hidden="true"
            >
              <path
                d="M28 8H12a4 4 0 00-4 4v20m32-12v8m0 0v8a4 4 0 01-4 4H12a4 4 0 01-4-4v-4m32-4l-3.172-3.172a4 4 0 00-5.656 0L28 28M8 32l9.172-9.172a4 4 0 015.656 0L28 28m0 0l4 4m4-24h8m-4-4v8"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div className="flex text-sm text-gray-600 justify-center">
              <label
                htmlFor="file-upload"
                className="relative cursor-pointer rounded-md font-medium text-blue-600 hover:text-blue-500 focus-within:outline-none focus-within:ring-2 focus-within:ring-offset-2 focus-within:ring-blue-500 pointer-events-auto"
              >
                <span>Upload a file</span>
                <input
                  id="file-upload"
                  name="file-upload"
                  type="file"
                  className="sr-only"
                  onChange={handleFileChange}
                  accept="application/pdf,image/jpeg,image/png"
                />
              </label>
              <p className="pl-1">or drag and drop</p>
            </div>
            <p className="text-xs text-gray-500">PDF, PNG, JPG up to 10MB</p>
          </div>
        </div>
        {file && (
          <div className="mt-4 flex items-center gap-3 p-3 bg-gray-50 border border-gray-200 rounded-lg text-left">
            <div className="flex-shrink-0 w-10 h-10 flex items-center justify-center rounded-md bg-blue-100">
              {file.type === "application/pdf" ? (
                <svg className="h-5 w-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                </svg>
              ) : (
                <svg className="h-5 w-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900 truncate">{file.name}</p>
              <p className="text-xs text-gray-500">{file.type.split("/")[1].toUpperCase()} · {(file.size / 1024).toFixed(1)} KB</p>
            </div>
            <button type="button" onClick={() => setFile(null)} className="flex-shrink-0 text-gray-400 hover:text-red-500 transition-colors" title="Remove file">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="mt-4 bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded relative flex items-start justify-between gap-2" role="alert">
          <span className="text-sm">{error}</span>
          <button type="button" onClick={() => setError("")} className="flex-shrink-0 text-red-500 hover:text-red-700">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      <div className="mt-8 flex items-center justify-end gap-x-6">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="text-sm font-semibold leading-6 text-gray-900"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleProcessFile}
          disabled={!file || loading}
          className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed"
        >
          {loading && <Spinner />}
          {loading ? progressStep || "Analyzing Document..." : "Process and Fill Form"}
        </button>
      </div>
    </div>
  );
};

export default UploadAdvise;
