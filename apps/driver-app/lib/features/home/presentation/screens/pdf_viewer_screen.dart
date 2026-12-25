import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:syncfusion_flutter_pdfviewer/pdfviewer.dart';
import 'package:dio/dio.dart';
import 'package:path_provider/path_provider.dart';
import 'package:open_filex/open_filex.dart';
import 'package:downloadsfolder/downloadsfolder.dart' hide Context, context;

import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';

class PdfViewerScreen extends StatefulWidget {
  final String url;
  final String title;

  const PdfViewerScreen({
    super.key,
    required this.url,
    required this.title,
  });

  @override
  State<PdfViewerScreen> createState() => _PdfViewerScreenState();
}

class _PdfViewerScreenState extends State<PdfViewerScreen> {
  bool _isDownloading = false;

  Future<void> _downloadAndOpen() async {
    setState(() {
      _isDownloading = true;
    });

    try {
      final tempDir = await getTemporaryDirectory();
      final fileName = 'contract_${DateTime.now().millisecondsSinceEpoch}.pdf';
      final tempPath = '${tempDir.path}/$fileName';

      final dio = Dio();
      await dio.download(widget.url, tempPath);

      if (!mounted) return;

      final downloadDir = await getDownloadDirectory();
      final saved = await copyFileIntoDownloadFolder(tempPath, fileName);
      if (!mounted) return;
      if (saved != true) {
        setState(() {
          _isDownloading = false;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('pdf_download_failed'))),
        );
        return;
      }

      setState(() {
        _isDownloading = false;
      });

      if (!mounted) return;

      final savePath = '${downloadDir.path}/$fileName';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            '${context.tr('pdf_downloaded_to')} $savePath',
            overflow: TextOverflow.ellipsis,
          ),
        ),
      );

      final result = await OpenFilex.open(savePath);
      if (result.type != ResultType.done && mounted) {
        if (kDebugMode) {
          debugPrint('open_filex: ${result.type} — ${result.message}');
        }
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('pdf_open_failed'))),
        );
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isDownloading = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('pdf_download_failed'))),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.appColors.surface,
      body: Column(
        children: [
          BrandedHeader(
            child: PageHeader(
              titleKey: 'pdf_viewer_title',
              title: widget.title,
              actions: [
                _isDownloading
                    ? Padding(
                        padding: const EdgeInsets.all(16.0),
                        child: SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: context.appColors.accent,
                          ),
                        ),
                      )
                    : IconButton(
                        icon: Icon(
                          Icons.download_rounded,
                          color: context.appColors.accent,
                        ),
                        onPressed: _downloadAndOpen,
                        tooltip: 'Download Contract',
                      ),
              ],
            ),
          ),
          Expanded(
            child: SafeArea(
              top: false,
              child: SfPdfViewer.network(widget.url),
            ),
          ),
        ],
      ),
    );
  }
}
