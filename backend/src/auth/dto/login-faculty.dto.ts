import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator'

export class LoginFacultyDto {
  @IsEmail()
  @MaxLength(254)
  email!: string

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password!: string

  /** Accepted for mobile clients; staff accounts are never device-locked. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'deviceId must be URL-safe' })
  deviceId?: string

  /** Second step of two-step sign-in: an authenticator, backup or emailed code. */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(/^[A-Za-z0-9 -]+$/, { message: 'mfaCode may only contain letters, digits, spaces and dashes' })
  mfaCode?: string
}
