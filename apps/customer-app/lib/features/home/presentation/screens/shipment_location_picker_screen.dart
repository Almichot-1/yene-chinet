import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';

import '../../../../core/config.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';

class ShipmentLocationPickerScreen extends StatefulWidget {
  final String title;
  final LatLng initialPoint;

  const ShipmentLocationPickerScreen({
    super.key,
    required this.title,
    required this.initialPoint,
  });

  @override
  State<ShipmentLocationPickerScreen> createState() =>
      _ShipmentLocationPickerScreenState();
}

class _ShipmentLocationPickerScreenState
    extends State<ShipmentLocationPickerScreen> {
  late LatLng _selectedPoint;
  final MapController _mapController = MapController();
  final TextEditingController _searchController = TextEditingController();

  bool _isSearching = false;
  bool _isConfirming = false;
  String? _searchError;
  List<_PlaceSearchResult> _searchResults = const [];

  @override
  void initState() {
    super.initState();
    _selectedPoint = widget.initialPoint;
  }

  void _selectPoint(LatLng point) {
    setState(() {
      _selectedPoint = point;
    });
    _mapController.move(point, 15.0);
  }

  Future<void> _confirmSelection() async {
    setState(() => _isConfirming = true);

    final uri = Uri.parse(
      'https://nominatim.openstreetmap.org/reverse?format=json&lat=${_selectedPoint.latitude}&lon=${_selectedPoint.longitude}&zoom=14&addressdetails=2',
    );

    try {
      final response = await http.get(uri, headers: {
        'User-Agent': 'YeneChinetApp/1.0',
        'Accept-Language': 'en',
      });

      String? label, city, region, addressLine1, addressLine2;

      if (response.statusCode >= 200 && response.statusCode < 300) {
        final jsonBody = jsonDecode(response.body);
        if (jsonBody.containsKey('address')) {
          final address = jsonBody['address'] as Map<String, dynamic>;

          final rawCity =
              address['city']?.toString() ??
              address['town']?.toString() ??
              address['village']?.toString() ??
              address['state_district']?.toString();
          final rawRegion =
              address['state']?.toString() ??
              address['region']?.toString() ??
              address['state_district']?.toString();

          bool isAddis(String? v) {
            if (v == null) return false;
            final l = v.toLowerCase()
                .replaceAll('ā', 'a').replaceAll('ī', 'i')
                .replaceAll('ē', 'e').replaceAll('ū', 'u')
                .replaceAll('ō', 'o');
            return l.contains('addis ababa') ||
                (l.contains('addis') && l.contains('ababa')) ||
                l.contains('አዲስ አበባ');
          }

          if (isAddis(rawRegion) || isAddis(rawCity)) {
            city = 'Addis Ababa';
            region = 'Addis Ababa';
          } else {
            String? stripNonLatin(String? text) {
              if (text == null) return null;
              final cleaned = text.replaceAll(
                RegExp(r'[\u1200-\u137F\u2D80-\u2DDF\uAB00-\uAB2F'
                    r'\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF'
                    r']'),
                '',
              ).trim();
              return cleaned.isNotEmpty ? cleaned : null;
            }
            city = stripNonLatin(rawCity);
            region = stripNonLatin(rawRegion);

            if (city != null && city.contains(RegExp(r'[,·|]'))) {
              city = city.split(RegExp(r'[,·|]')).first.trim();
            }
          }

          final road = address['road']?.toString();
          final houseNumber = address['house_number']?.toString();
          if (road != null) {
            addressLine1 = houseNumber != null ? '$houseNumber $road' : road;
          }
          addressLine2 = address['suburb']?.toString() ??
                         address['neighbourhood']?.toString() ??
                         address['quarter']?.toString();

          label =
              address['amenity']?.toString() ??
              address['building']?.toString() ??
              jsonBody['name']?.toString();

          if (label == null || label.isEmpty) {
            final splitName = jsonBody['display_name']?.toString().split(',');
            if (splitName != null && splitName.isNotEmpty) {
              label = splitName[0].trim();
            }
          }
        }
      }

      if (!mounted) return;
      Navigator.pop(context, {
        'point': _selectedPoint,
        'label': label,
        'city': city,
        'region': region,
        'addressLine1': addressLine1,
        'addressLine2': addressLine2,
      });
    } catch (e) {
      if (!mounted) return;
      Navigator.pop(context, {'point': _selectedPoint});
    } finally {
      if (mounted) {
        setState(() => _isConfirming = false);
      }
    }
  }

  Future<void> _searchPlaces() async {
    final query = _searchController.text.trim();
    if (query.isEmpty) {
      setState(() {
        _searchResults = const [];
        _searchError = null;
      });
      return;
    }

    setState(() {
      _isSearching = true;
      _searchError = null;
    });

    final uri = Uri.parse(
      'https://nominatim.openstreetmap.org/search?format=json&q=${Uri.encodeQueryComponent(query)}&limit=10',
    );

    try {
      final response = await http.get(uri, headers: {
        'User-Agent': 'YeneChinetApp/1.0',
      });

      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw Exception('Search failed (${response.statusCode})');
      }

      final jsonBody = jsonDecode(response.body);
      if (jsonBody is! List) {
        throw Exception('Unexpected search response');
      }

      final parsedResults = jsonBody
          .whereType<Map<String, dynamic>>()
          .map(_PlaceSearchResult.fromJson)
          .where((result) => result != null)
          .cast<_PlaceSearchResult>()
          .toList();

      if (!mounted) {
        return;
      }

      setState(() {
        _searchResults = parsedResults;
        _isSearching = false;
        _searchError = parsedResults.isEmpty
            ? context.tr('location.picker.noPlaces')
            : null;
      });
    } catch (e) {
      if (!mounted) {
        return;
      }
      setState(() {
        _isSearching = false;
        _searchError = context.tr('location.picker.searchFailed');
      });
    }
  }

  void _selectSearchResult(_PlaceSearchResult result) {
    FocusScope.of(context).unfocus();
    _searchController.text = result.displayName;
    _selectPoint(result.point);
    setState(() {
      _searchResults = const [];
      _searchError = null;
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  String _localizedLocationTitle() {
    final normalized = widget.title.toLowerCase();
    if (normalized == 'pickup') {
      return context.tr('price.estimate.pickup');
    }
    if (normalized == 'destination' || normalized == 'dropoff') {
      return context.tr('price.estimate.dropoff');
    }
    return widget.title;
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      appBar: AppBar(
        leading: IconButton(
          onPressed: () => Navigator.maybePop(context),
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          icon: Icon(Icons.arrow_back, color: appColors.accent),
        ),
        title: Text(
          '${context.tr('location.picker.pick')} ${_localizedLocationTitle()} ${context.tr('location.picker.location')}',
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w800,
            fontSize: 18,
          ),
        ),
        centerTitle: true,
      ),
      body: Stack(
        children: [
          FlutterMap(
            mapController: _mapController,
            options: MapOptions(
              initialCenter: _selectedPoint,
              initialZoom: 14.0,
              onTap: (tapPosition, point) {
                _selectPoint(point);
              },
            ),
            children: [
              TileLayer(
                urlTemplate: gebetamapTileUrl,
                userAgentPackageName: 'com.example.yene_chinet',
              ),
              MarkerLayer(
                markers: [
                  Marker(
                    point: _selectedPoint,
                    width: 52,
                    height: 52,
                    child: Icon(
                      Icons.location_on,
                      color: appColors.accent,
                      size: 46,
                    ),
                  ),
                ],
              ),
            ],
          ),
          Positioned(
            top: 12,
            left: 16,
            right: 16,
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: appColors.surface,
                borderRadius: BorderRadius.circular(18),
                boxShadow: const [
                  BoxShadow(
                    color: Color.fromRGBO(0, 0, 0, 0.08),
                    blurRadius: 16,
                    offset: Offset(0, 6),
                  ),
                ],
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: _searchController,
                    textInputAction: TextInputAction.search,
                    onSubmitted: (_) => _searchPlaces(),
                    decoration: InputDecoration(
                      hintText: context.tr('location.picker.searchHint'),
                      prefixIcon: Icon(Icons.search, color: appColors.accent),
                      suffixIcon: _isSearching
                          ? Padding(
                              padding: const EdgeInsets.all(12),
                              child: SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  valueColor: AlwaysStoppedAnimation<Color>(
                                    appColors.accent,
                                  ),
                                ),
                              ),
                            )
                          : IconButton(
                              onPressed: _searchPlaces,
                              icon: Icon(
                                Icons.arrow_forward,
                                color: appColors.accent,
                              ),
                            ),
                      filled: true,
                      fillColor: appColors.surfaceVariant,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(14),
                        borderSide: BorderSide.none,
                      ),
                    ),
                  ),
                  if (_searchError != null) ...[
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Text(
                        _searchError!,
                        style: TextStyle(
                          color: appColors.danger,
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                  if (_searchResults.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 190),
                      child: ListView.separated(
                        shrinkWrap: true,
                        itemCount: _searchResults.length,
                        separatorBuilder: (context, index) =>
                            const Divider(height: 1),
                        itemBuilder: (context, index) {
                          final result = _searchResults[index];
                          return ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            leading: Icon(
                              Icons.place_outlined,
                              color: appColors.accent,
                            ),
                            title: Text(
                              result.displayName,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontWeight: FontWeight.w600,
                                color: appColors.primaryText,
                                fontSize: 13,
                              ),
                            ),
                            onTap: () => _selectSearchResult(result),
                          );
                        },
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          Positioned(
            left: 16,
            right: 16,
            bottom: 16,
            child: Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: appColors.surface,
                borderRadius: BorderRadius.circular(24),
                boxShadow: const [
                  BoxShadow(
                    color: Color.fromRGBO(0, 0, 0, 0.08),
                    blurRadius: 20,
                    offset: Offset(0, -8),
                  ),
                ],
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    context.tr('location.picker.tapInstruction'),
                    style: TextStyle(
                      color: appColors.secondaryText,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 14),
                  ElevatedButton.icon(
                    onPressed: _isConfirming ? null : _confirmSelection,
                    icon: _isConfirming
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              valueColor: AlwaysStoppedAnimation<Color>(
                                Colors.white,
                              ),
                            ),
                          )
                        : const Icon(Icons.check_circle_outline, size: 20),
                    label: Text(
                      context.tr('location.picker.useThisLocation'),
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: appColors.primaryAction,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _PlaceSearchResult {
  final String displayName;
  final LatLng point;

  const _PlaceSearchResult({required this.displayName, required this.point});

  static _PlaceSearchResult? fromJson(Map<String, dynamic> json) {
    final name = json['display_name']?.toString();
    final latitude = double.tryParse(json['lat']?.toString() ?? '');
    final longitude = double.tryParse(
      (json['lng'] ?? json['lon'])?.toString() ?? '',
    );

    if (name == null || latitude == null || longitude == null) {
      return null;
    }

    return _PlaceSearchResult(
      displayName: name,
      point: LatLng(latitude, longitude),
    );
  }
}
