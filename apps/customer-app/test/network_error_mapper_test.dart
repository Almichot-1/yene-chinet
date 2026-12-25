import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import 'package:mobile_customer/core/api_exceptions.dart';
import 'package:mobile_customer/core/network_error_mapper.dart';

void main() {
  group('NetworkErrorMapper.isNetworkFailure', () {
    test('true for transport errors', () {
      expect(NetworkErrorMapper.isNetworkFailure(const SocketException('offline')),
          isTrue);
      expect(NetworkErrorMapper.isNetworkFailure(TimeoutException('timeout')),
          isTrue);
      expect(
        NetworkErrorMapper.isNetworkFailure(
          http.ClientException('connection refused'),
        ),
        isTrue,
      );
      expect(
        NetworkErrorMapper.isNetworkFailure(
          const NetworkException(message: 'network down'),
        ),
        isTrue,
      );
    });

    test('true for repos that rethrow Exception(networkKey)', () {
      // Repositories catch the transport error and rethrow a plain
      // Exception whose message is the localized network key. These must still
      // count as retryable network failures (see NetworkErrorMapper keyFor).
      expect(
        NetworkErrorMapper.isNetworkFailure(
          Exception('error.networkConnection'),
        ),
        isTrue,
      );
      expect(
        NetworkErrorMapper.isNetworkFailure(Exception('error.networkTimeout')),
        isTrue,
      );
      expect(
        NetworkErrorMapper.isNetworkFailure(Exception('error.generic')),
        isFalse,
      );
    });

    test('false for server/business errors and format errors', () {
      expect(
        NetworkErrorMapper.isNetworkFailure(
          ApiException(message: 'Driver already booked', statusCode: 400),
        ),
        isFalse,
      );
      expect(NetworkErrorMapper.isNetworkFailure(FormatException('bad json')),
          isFalse);
      expect(NetworkErrorMapper.isNetworkFailure('some string'), isFalse);
    });
  });

  group('NetworkErrorMapper.friendlyMessage', () {
    test('does not leak raw exception text', () {
      final message = NetworkErrorMapper.friendlyMessage(
        SocketException('Some secret detail'),
      );
      expect(message.contains('Some secret detail'), isFalse);
      expect(message.contains('Unable to connect'), isTrue);
    });
  });
}