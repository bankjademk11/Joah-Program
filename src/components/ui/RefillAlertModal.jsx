import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X, CheckCircle2, Sparkles, FileSpreadsheet, Loader2 } from 'lucide-react';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { useLowStock } from '../../contexts/LowStockContext';
import lowStockSound from '../../assets/Sound/lowstockstore.mp3';
import SkuTimelineModal from './SkuTimelineModal';

export default function RefillAlertModal() {
    const { refillableItems, isRefillPopupOpen, dismissRefillPopup, viewingBranch } = useLowStock();
    const audioRef = useRef(null);
    const [timelineBarcode, setTimelineBarcode] = useState(null);
    const [timelineItemName, setTimelineItemName] = useState('');
    const [isExporting, setIsExporting] = useState(false);

    const handleExportExcel = async () => {
        if (isExporting || !refillableItems || refillableItems.length === 0) return;
        setIsExporting(true);
        try {
            const branchName = viewingBranch || localStorage.getItem('joah_branch_id') || 'JOAH';
            const now = new Date();
            const dateStr = now.toISOString().slice(0, 10);
            const dateTimeStr = now.toLocaleString('en-GB', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
            });

            // Sort by Warehouse Rack Location so staff can pick in aisle order
            const sortedItems = [...refillableItems].sort((a, b) =>
                String(a.warehouseRack || '').localeCompare(String(b.warehouseRack || ''), undefined, { numeric: true })
            );

            const totalFetchQty = sortedItems.reduce(
                (sum, item) => sum + Math.min(Number(item.neededQty || 0), Number(item.warehouseQty || 0)),
                0
            );

            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'JOAH Inventory System';
            workbook.created = now;

            const worksheet = workbook.addWorksheet('Refill Handover', {
                pageSetup: {
                    paperSize: 9,
                    orientation: 'landscape',
                    fitToPage: true,
                    fitToWidth: 1,
                    fitToHeight: 0,
                    printTitlesRow: '1:4',
                },
            });

            // Row 1: Title Banner
            worksheet.mergeCells('A1:K1');
            const titleCell = worksheet.getCell('A1');
            titleCell.value = `📦 ໃບເບີກເຕີມສິນຄ້າໜ້າຮ້ານດ່ວນ — ສາຂາ ${branchName} (REFILL HANDOVER LIST)`;
            titleCell.font = { name: 'Phetsarath OT', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
            titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFBE123C' } };
            titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
            worksheet.getRow(1).height = 34;

            // Row 2: Subtitle / Metadata
            worksheet.mergeCells('A2:K2');
            const subCell = worksheet.getCell('A2');
            subCell.value = `ວັນທີ/ເວລາອອກໃບ: ${dateTimeStr}   |   ສາຂາ: ${branchName}   |   ທັງໝົດ: ${sortedItems.length} ລາຍການ   |   ລວມເບີກເຕີມ: ${totalFetchQty} ຊິ້ນ`;
            subCell.font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FF334155' } };
            subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF1F2' } };
            subCell.alignment = { horizontal: 'center', vertical: 'middle' };
            worksheet.getRow(2).height = 22;

            // Row 3: Spacer
            worksheet.getRow(3).height = 8;

            // Row 4: Table Headers
            const headers = [
                'ລຳດັບ',
                'ໂລເຄຊັ່ນຫຼັງສາງ (ຈຸດເບີກ)',
                'ບາໂຄດ (Barcode)',
                'ຊື່ສິນຄ້າ (Product Name)',
                'ໝວດໝູ່',
                'ໂລເຄຊັ່ນໜ້າຮ້ານ (ຈຸດວາງ)',
                'ໜ້າຮ້ານ',
                'ຫຼັງສາງ',
                'ຈຳນວນເບີກເຕີມ',
                'ເຕີມແລ້ວ (✓)',
                'ໝາຍເຫດ / ຜູ້ຮັບຜິດຊອບ',
            ];

            const headerRow = worksheet.getRow(4);
            headerRow.height = 28;
            headers.forEach((text, i) => {
                const cell = headerRow.getCell(i + 1);
                cell.value = text;
                cell.font = { name: 'Phetsarath OT', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FF94A3B8' } },
                    left: { style: 'thin', color: { argb: 'FF94A3B8' } },
                    bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
                    right: { style: 'thin', color: { argb: 'FF94A3B8' } },
                };
            });

            // Data Rows
            sortedItems.forEach((item, idx) => {
                const rowNumber = idx + 5;
                const row = worksheet.getRow(rowNumber);
                row.height = 24;

                const fetchQty = Math.min(Number(item.neededQty || 0), Number(item.warehouseQty || 0));
                const isEven = idx % 2 === 1;
                const baseBg = isEven ? 'FFF8FAFC' : 'FFFFFFFF';

                row.getCell(1).value = idx + 1;
                row.getCell(2).value = String(item.warehouseRack || '-');
                row.getCell(3).value = String(item.barcode || '-');
                row.getCell(3).numFmt = '@'; // Keep 13-digit barcodes as exact text
                row.getCell(4).value = String(item.name || '-');
                row.getCell(5).value = String(item.category1 || '-');
                row.getCell(6).value = String(item.rackLocation || '-');
                row.getCell(7).value = Number(item.qty || 0);
                row.getCell(8).value = Number(item.warehouseQty || 0);
                row.getCell(9).value = fetchQty;
                row.getCell(10).value = '☐';
                row.getCell(11).value = '';

                for (let c = 1; c <= 11; c++) {
                    const cell = row.getCell(c);
                    cell.font = { name: 'Phetsarath OT', size: 10, color: { argb: 'FF0F172A' } };
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseBg } };
                    cell.border = {
                        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                    };
                }

                row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
                row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
                row.getCell(2).font = { name: 'Phetsarath OT', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
                row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };

                row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
                row.getCell(4).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
                row.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };
                row.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' };
                row.getCell(6).font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FF1E293B' } };

                row.getCell(7).alignment = { horizontal: 'center', vertical: 'middle' };
                row.getCell(7).font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FFBE123C' } };

                row.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' };

                row.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
                row.getCell(9).font = { name: 'Phetsarath OT', size: 11, bold: true, color: { argb: 'FF047857' } };
                row.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };

                row.getCell(10).alignment = { horizontal: 'center', vertical: 'middle' };
                row.getCell(10).font = { name: 'Segoe UI Symbol', size: 12, color: { argb: 'FF64748B' } };
                row.getCell(11).alignment = { horizontal: 'left', vertical: 'middle' };
            });

            // Summary Row
            const summaryRowIdx = sortedItems.length + 5;
            const summaryRow = worksheet.getRow(summaryRowIdx);
            summaryRow.height = 26;

            worksheet.mergeCells(`A${summaryRowIdx}:H${summaryRowIdx}`);
            const sumLabel = worksheet.getCell(`A${summaryRowIdx}`);
            sumLabel.value = `ລວມທັງໝົດ ${sortedItems.length} ລາຍການ — ຈຳນວນຕ້ອງເບີກເຕີມລວມ:`;
            sumLabel.font = { name: 'Phetsarath OT', size: 11, bold: true, color: { argb: 'FF0F172A' } };
            sumLabel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
            sumLabel.alignment = { horizontal: 'right', vertical: 'middle' };

            const sumVal = worksheet.getCell(`I${summaryRowIdx}`);
            sumVal.value = totalFetchQty;
            sumVal.font = { name: 'Phetsarath OT', size: 12, bold: true, color: { argb: 'FF047857' } };
            sumVal.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
            sumVal.alignment = { horizontal: 'center', vertical: 'middle' };

            worksheet.mergeCells(`J${summaryRowIdx}:K${summaryRowIdx}`);
            const sumUnit = worksheet.getCell(`J${summaryRowIdx}`);
            sumUnit.value = 'ຊິ້ນ';
            sumUnit.font = { name: 'Phetsarath OT', size: 10.5, bold: true, color: { argb: 'FF334155' } };
            sumUnit.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
            sumUnit.alignment = { horizontal: 'left', vertical: 'middle' };

            for (let c = 1; c <= 11; c++) {
                summaryRow.getCell(c).border = {
                    top: { style: 'medium', color: { argb: 'FF334155' } },
                    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
                    bottom: { style: 'medium', color: { argb: 'FF334155' } },
                    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
                };
            }

            // Handover Sign-off Row
            const signRowIdx = summaryRowIdx + 2;
            worksheet.mergeCells(`A${signRowIdx}:K${signRowIdx}`);
            const signCell = worksheet.getCell(`A${signRowIdx}`);
            signCell.value = 'ຜູ້ຈັດເບີກ (ຫຼັງສາງ): __________________________     ຜູ້ຮັບເຕີມ (ໜ້າຮ້ານ): __________________________     ວັນທີ/ເວລາສຳເລັດ: ___________________';
            signCell.font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FF334155' } };
            signCell.alignment = { horizontal: 'center', vertical: 'middle' };
            worksheet.getRow(signRowIdx).height = 28;

            // Column Widths
            const colWidths = [7, 20, 18, 36, 16, 18, 10, 10, 15, 13, 24];
            colWidths.forEach((w, i) => {
                worksheet.getColumn(i + 1).width = w;
            });

            const buffer = await workbook.xlsx.writeBuffer();
            const blob = new Blob([buffer], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            const safeBranch = String(branchName).replace(/[\\/:*?"<>|]/g, '_');
            saveAs(blob, `ໃບເບີກເຕີມໜ້າຮ້ານ_${safeBranch}_${dateStr}.xlsx`);
        } catch (err) {
            console.error('[RefillAlertModal] Export Excel error:', err);
            alert('ສົ່ງອອກ Excel ບໍ່ສຳເລັດ: ' + (err?.message || 'Unknown error'));
        } finally {
            setIsExporting(false);
        }
    };

    useEffect(() => {
        if (isRefillPopupOpen && refillableItems.length > 0) {
            document.body.style.overflow = 'hidden';
            // Play the MP3 alert sound
            try {
                if (!audioRef.current) {
                    audioRef.current = new Audio(lowStockSound);
                    audioRef.current.volume = 0.8;
                }
                audioRef.current.currentTime = 0;
                audioRef.current.play().catch(e => console.warn('Audio play prevented:', e));
            } catch (e) {
                console.warn('Audio init error:', e);
            }
        } else {
            document.body.style.overflow = '';
            // Stop audio if popup closes
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current.currentTime = 0;
            }
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [isRefillPopupOpen, refillableItems.length]);

    if (!isRefillPopupOpen || !refillableItems || refillableItems.length === 0) {
        return null;
    }

    return createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 font-lao animate-in fade-in duration-200">
            <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-rose-500/30 overflow-hidden flex flex-col max-h-[90vh]">

                {/* Header Banner */}
                <div className="bg-gradient-to-r from-rose-600 via-red-600 to-amber-600 p-4 text-white relative shrink-0">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 bg-white/20 rounded-2xl animate-bounce shrink-0">
                                <Bell className="w-6 h-6 text-white" />
                            </div>
                            <div>
                                <h3 className="font-bold text-lg leading-tight">
                                    🚨 ຕ້ອງເຕີມສິນຄ້າໜ້າຮ້ານດ່ວນ!
                                </h3>
                                <p className="text-xs text-rose-100 mt-0.5 font-medium">
                                    ພົບສິນຄ້າໜ້າຮ້ານ 0 ຊິ້ນ ແຕ່ມີໃນຫຼັງສາງ ({refillableItems.length} ລາຍການ)
                                </p>
                            </div>
                        </div>

                        <button
                            onClick={dismissRefillPopup}
                            className="p-1.5 rounded-full hover:bg-white/20 transition-colors text-white/80 hover:text-white"
                            title="ປິດ"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                {/* Body - Scrollable Items List */}
                <div className="p-4 overflow-y-auto space-y-3 flex-1 bg-slate-50 dark:bg-slate-950/50">
                    {refillableItems.map((item, index) => {
                        const fetchQty = Math.min(item.neededQty, item.warehouseQty);

                        return (
                            <div
                                key={item.id || index}
                                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden"
                            >
                                <div className="absolute top-0 left-0 bottom-0 w-1.5 bg-rose-500" />

                                <div className="pl-2">
                                    <div className="flex items-start justify-between gap-2 mb-1.5">
                                        <h4 className="font-semibold text-slate-800 dark:text-slate-100 text-sm line-clamp-2">
                                            {item.name}
                                        </h4>
                                        <span className="shrink-0 px-2 py-0.5 text-[11px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 rounded-full border border-rose-200 dark:border-rose-800">
                                            ໜ້າຮ້ານ: 0
                                        </span>
                                    </div>

                                    <div className="flex items-center justify-between gap-2 mb-2">
                                        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                            {item.barcode}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                const bc = item.barcode && item.barcode !== '-' ? item.barcode : (item.id || item.barcode_no || '');
                                                console.log('🔍 Clicked SKU Timeline for:', bc, item);
                                                setTimelineBarcode(bc || 'UNKNOWN');
                                                setTimelineItemName(item.name || '');
                                            }}
                                            className="flex items-center gap-1 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 px-2 py-0.5 rounded-md border border-blue-500 shadow-sm transition-all active:scale-95 cursor-pointer"
                                        >
                                            <Sparkles size={11} className="text-amber-300 animate-pulse" />
                                            <span>ປະຫວັດ SKU</span>
                                        </button>
                                    </div>

                                    {/* Warehouse & Rack Box */}
                                    <div className="grid grid-cols-2 gap-2 bg-slate-100 dark:bg-slate-800/80 p-2.5 rounded-xl text-xs">
                                        <div>
                                            <span className="text-slate-400 block text-[10px] uppercase tracking-wider">
                                                📍 ໂລເຄຊັ່ນໜ້າຮ້ານ
                                            </span>
                                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                                                {item.rackLocation}
                                            </span>
                                        </div>

                                        <div className="bg-emerald-50 dark:bg-emerald-950/60 p-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/60">
                                            <span className="text-emerald-700 dark:text-emerald-400 block text-[10px] font-bold uppercase tracking-wider">
                                                📦 ຫຼັງສາງ (ລັອກ {item.warehouseRack})
                                            </span>
                                            <span className="font-extrabold text-emerald-800 dark:text-emerald-300 text-sm">
                                                ເບີກເຕີມ: {fetchQty} ຊິ້ນ
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Footer Actions */}
                <div className="p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2">
                    <button
                        type="button"
                        onClick={handleExportExcel}
                        disabled={isExporting}
                        className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold rounded-2xl border border-slate-700 shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2 text-xs sm:text-sm cursor-pointer disabled:opacity-60"
                    >
                        {isExporting ? (
                            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                        ) : (
                            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                        )}
                        <span>
                            {isExporting
                                ? 'ກຳລັງສ້າງໄຟລ໌ Excel...'
                                : `Export Excel ສົ່ງມອບພະນັກງານ (${refillableItems.length} ລາຍການ)`}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={dismissRefillPopup}
                        className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold rounded-2xl shadow-lg shadow-emerald-600/25 active:scale-[0.98] transition-all flex items-center justify-center gap-2 text-sm cursor-pointer"
                    >
                        <CheckCircle2 className="w-5 h-5" />
                        <span>ຮັບຊາບ (ແຈ້ງເຕືອນໃໝ່ອີກ 15 ນາທີ)</span>
                    </button>
                </div>

                {/* SKU Timeline Modal */}
                <SkuTimelineModal
                    barcode={timelineBarcode}
                    itemName={timelineItemName}
                    isOpen={!!timelineBarcode}
                    onClose={() => setTimelineBarcode(null)}
                />

            </div>
        </div>,
        document.body
    );
}
